export * as HarnessLive from "./live.js"

import type { Dirent } from "node:fs"
import { execFile } from "node:child_process"
import fs from "node:fs/promises"
import path from "node:path"
import type { SessionState } from "@openrho/schema/session-state"
import { CodexHarness } from "./codex.js"
import { Harness } from "./harness.js"

/**
 * The agents working on this computer right now, read from the files each tool keeps. Read-only, and it never reads a
 * transcript whole (they grow to gigabytes): the start for the first line a person typed, the end for what is going on.
 */

/** `asks`: it really waits for the person (a question, a permission, a limit). A turn that is just over is `finished`. */
/** One vocabulary with the chats here (line 112); `unknown` says the files do not tell. */
export type State = SessionState.Name | "unknown"

export interface Why {
  readonly state: State
  readonly reason?: SessionState.Reason
  /** When the sleep is over, where the file says. */
  readonly until?: number
}

/** Kimi Code and Grok Build are seen here; only Claude and Codex chats can be brought over. */
export type Tool = Harness.Name | "kimi" | "grok"

export interface Agent {
  readonly harness: Tool
  /** `${harness}:${externalID}`, the id the import door takes. */
  readonly id: string
  readonly externalID: string
  readonly file?: string
  readonly project: string
  /** What it is on now, in one line: the tool's own title for the chat, else the person's newest words. */
  readonly title?: string
  readonly state: State
  readonly reason?: SessionState.Reason
  readonly until?: number
  /** The pull request this chat opened, where the tool wrote it down. */
  readonly pr?: { readonly number: number; readonly url: string }
  readonly updatedAt: number
  /** The tool's folder, for asking that sign-in about its plan. */
  readonly folder?: string
}

export interface PlanWindow {
  readonly harness: Harness.Name
  readonly account?: string
  readonly window: "five_hour" | "week"
  /** Undefined when the window has started again since it was read: what is left now is not known. */
  readonly leftPercent?: number
  readonly resetsAt?: number
  readonly asOf: number
}

export interface Folders {
  readonly claude: string[]
  readonly codex: string[]
  readonly kimi: string[]
  readonly grok: string[]
}

/** The name of the program that has this process number, where the system can say. */
export type Image = (pid: number) => Promise<string | undefined>

export interface ScanInput {
  readonly image?: Image
  readonly home: string
  readonly env?: NodeJS.ProcessEnv
  readonly now?: number
  /** When a Claude sign-in whose plan is used up starts again, where its meter has said. */
  readonly resetAt?: (folder: string, now: number) => number | undefined
}

/** The largest transcript copied into a chat whole; of a longer one, the newest part. */
export const MAX_IMPORT_BYTES = 64 * 1024 * 1024
const NEWEST_BYTES = 8 * 1024 * 1024

/** A transcript to copy into a chat: all of it, or its first line (where it ran) and its newest whole lines. */
export async function transcriptText(
  file: string,
  size: number,
  { limit, keep }: { limit: number; keep: number } = { limit: MAX_IMPORT_BYTES, keep: NEWEST_BYTES },
) {
  if (size <= limit) return fs.readFile(file, "utf8")
  const first = await head(file, (line) => JSON.stringify(line))
  const newest = (await tail(file, keep)).map((line) => JSON.stringify(line))
  return [first, ...newest].join("\n") + "\n"
}
export const RECENT_MS = 24 * 60 * 60_000
/** Codex writes nothing while a long command runs. */
const OPEN_TURN_MS = 30 * 60_000
/** With a command still out, the silence is the command's. */
const OPEN_CALL_MS = 6 * 60 * 60_000
const STOPPED_SHOWN = 8
/** Codex keeps no list of open sessions, so an unanswered question counts only this long. */
const ASKED_MS = 6 * 60 * 60_000
const CHUNK = 256 * 1024
const HEAD_BYTES = 4 * 1024 * 1024
const TAIL_BYTES = 256 * 1024
/** How far back a turn's start or end is looked for in one very long turn. */
const MAX_TURN_BYTES = 16 * 1024 * 1024
/** A record of a running session or a sign of one; anything bigger is not that. */
const MAX_RECORD_BYTES = 1024 * 1024

type Line = Record<string, unknown>

const record = (value: unknown): Line | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Line) : undefined

const text = (value: unknown) => (typeof value === "string" && value ? value : undefined)

const entries = (dir: string): Promise<Dirent[]> => fs.readdir(dir, { withFileTypes: true }).catch(() => [])

const modified = (file: string) =>
  fs.stat(file).then(
    (stat) => (stat.isFile() ? stat.mtimeMs : undefined),
    () => undefined,
  )

/** The tools' own folders: the default, the one the environment names, and the numbered ones beside them. */
export async function folders(home: string, env: NodeJS.ProcessEnv = process.env): Promise<Folders> {
  const beside = (await entries(home)).map((entry) => entry.name)
  const find = async (base: string, named: string | undefined, holds: string) => {
    const wanted = [
      ...(named ? [named] : []),
      path.join(home, base),
      ...beside.filter((name) => name.startsWith(base + "-")).map((name) => path.join(home, name)),
    ]
    const found = new Map<string, string>()
    for (const dir of wanted) {
      const real = await fs.realpath(path.join(dir, holds)).catch(() => undefined)
      if (real && !found.has(real)) found.set(real, dir)
    }
    return [...found.values()]
  }
  return {
    claude: await find(".claude", env.CLAUDE_CONFIG_DIR, "projects"),
    codex: await find(".codex", env.CODEX_HOME, "sessions"),
    kimi: await find(".kimi-code", env.KIMI_CODE_HOME, "session_index.jsonl"),
    grok: await find(".grok", env.GROK_HOME, "sessions"),
  }
}

/** Reads from the start until `pick` answers, a chunk at a time. */
async function head<T>(file: string, pick: (line: Line) => T | undefined): Promise<T | undefined> {
  const handle = await fs.open(file, "r").catch(() => undefined)
  if (!handle) return
  try {
    const buffer = Buffer.alloc(CHUNK)
    let rest: Buffer = Buffer.alloc(0)
    for (let offset = 0; offset < HEAD_BYTES; ) {
      const { bytesRead } = await handle.read(buffer, 0, CHUNK, offset)
      if (bytesRead === 0) break
      offset += bytesRead
      rest = Buffer.concat([rest, buffer.subarray(0, bytesRead)])
      const end = rest.lastIndexOf(10)
      if (end < 0) continue
      for (const line of Harness.lines(rest.subarray(0, end).toString("utf8"))) {
        const found = pick(line)
        if (found !== undefined) return found
      }
      rest = rest.subarray(end + 1)
    }
    for (const line of Harness.lines(rest.toString("utf8"))) return pick(line)
  } finally {
    await handle.close()
  }
}

/** The complete lines in the last `bytes` of a file. */
export async function tail(file: string, bytes = TAIL_BYTES): Promise<Line[]> {
  const handle = await fs.open(file, "r").catch(() => undefined)
  if (!handle) return []
  try {
    const { size } = await handle.stat()
    const start = Math.max(0, size - bytes)
    // One byte more than asked: it says whether the first line begins here or was cut.
    const from = Math.max(0, start - 1)
    const buffer = Buffer.alloc(size - from)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, from)
    const read = buffer.toString("utf8", 0, bytesRead)
    return [...Harness.lines(start === 0 ? read : read.slice(read.indexOf("\n") + 1))]
  } finally {
    await handle.close()
  }
}

/** Is the process still there? A registry file outlives a process that was killed. */
function alive(pid: unknown) {
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) return false
  try {
    // A tool the person runs is theirs to signal: one that may not be is somebody else's process.
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const images = new Map<number, { at: number; name: string | undefined }>()

/** Windows hands a dead process's number to the next program, so ask which one has it. No window opens. */
const windowsImage: Image = async (pid) => {
  const known = images.get(pid)
  if (known && Date.now() - known.at < 60_000) return known.name
  const name = await new Promise<string | undefined>((resolve) =>
    execFile(
      "tasklist",
      ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"],
      { windowsHide: true, timeout: 5000 },
      (error, out) => resolve(error ? undefined : /^"([^"]+)"/.exec(out)?.[1]),
    ),
  )
  images.set(pid, { at: Date.now(), name })
  return name
}

/** Is the tool that wrote this record still the one running under its number? */
async function running(row: Line, program: RegExp, image: Image | undefined) {
  const pid = row.pid
  if (!alive(pid)) return false
  if (image) return program.test((await image(pid as number)) ?? "")
  // Claude notes when its process started; Linux says when the one with that number did.
  const started = text(row.procStart)
  if (!started || process.platform !== "linux") return true
  const stat = await fs.readFile(`/proc/${pid}/stat`, "utf8").catch(() => undefined)
  return stat === undefined || stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19] === started
}

interface Opening {
  readonly title?: string
  readonly project?: string
  /** OpenRho's own Claude runs are chats here already. */
  readonly ours: boolean
}

/** What was read from a file, until the file changes. */
function memo<T>(keep: (value: T) => boolean) {
  const seen = new Map<string, { stamp: number; value: T }>()
  return async (file: string, stamp: number, read: () => Promise<T>) => {
    const known = seen.get(file)
    if (known && (known.stamp === stamp || keep(known.value))) return known.value
    const value = await read()
    seen.set(file, { stamp, value })
    return value
  }
}

// A first line never changes once written; a file without one yet is read again only after it was written to.
const openings = memo<Opening>((opening) => opening.title !== undefined)
const metas = memo<Line | undefined>((meta) => meta !== undefined)
const ends = memo<Line[]>(() => false)
const latests = memo<Latest>(() => false)

const claudeOpening = (file: string, at: number) => openings(file, at, () => readOpening(file))

async function readOpening(file: string): Promise<Opening> {
  let project: string | undefined
  let ours = false
  const title = await head(file, (line) => {
    project ??= text(line.cwd)
    if (line.entrypoint === "openrho") ours = true
    if (line.type !== "user" || line.isSidechain === true || line.isMeta === true || line.isCompactSummary === true)
      return
    return Harness.typed(record(line.message)?.content)
  })
  return { title, project, ours }
}

interface Latest {
  readonly title?: string
  readonly words?: string
  /** A question to the person that is open in the tool itself. */
  readonly choice: boolean
  /** A tool was asked for and has no result yet: running, or waiting for permission. */
  readonly pending: boolean
  /** The error its last request ended in. */
  readonly failure?: string
  /** The person stopped the turn. */
  readonly stopped: boolean
  /** It has answered what the person said last. */
  readonly answered: boolean
  /** A wake-up it set for itself. */
  readonly wake?: { readonly until?: number }
  /** The last thing it said ends in a question. */
  readonly question: boolean
  readonly pr?: Agent["pr"]
}

const CHOICES = new Set(["AskUserQuestion", "ExitPlanMode"])

const asksSomething = (value: unknown) => typeof value === "string" && value.trimEnd().endsWith("?")

/** When a one-time cron of fixed minute, hour, day and month is due, in the computer's own time. */
function onceAt(cron: string | undefined, from: number) {
  const [minute, hour, day, month] = (cron ?? "").trim().split(/\s+/).map(Number)
  if (![minute, hour, day, month].every(Number.isInteger)) return
  const due = new Date(from)
  due.setMonth(month! - 1, day)
  due.setHours(hour!, minute, 0, 0)
  if (due.getTime() < from) due.setFullYear(due.getFullYear() + 1)
  return due.getTime()
}

async function readLatest(file: string): Promise<Latest> {
  let made: string | undefined
  let given: string | undefined
  let words: string | undefined
  let failure: string | undefined
  let stopped = false
  let answered = false
  let loop: Latest["wake"]
  let cron: (NonNullable<Latest["wake"]> & { readonly once?: string }) | undefined
  let pr: Agent["pr"]
  let question = false
  const open = new Map<string, string>()
  for (const line of await tail(file)) {
    if (line.type === "ai-title") made = Harness.titleFrom(text(line.aiTitle) ?? "") ?? made
    // A branched chat is named by the tool after the words it was branched at, which says nothing about now.
    if (line.type === "custom-title" && !text(line.customTitle)?.endsWith("(Branch)"))
      given = Harness.titleFrom(text(line.customTitle) ?? "") ?? given
    if (line.type === "last-prompt") words = Harness.typed(line.lastPrompt) ?? words
    if (line.type === "pr-link" && typeof line.prNumber === "number" && text(line.prUrl))
      pr = { number: line.prNumber, url: String(line.prUrl) }
    if ((line.type !== "user" && line.type !== "assistant") || line.isSidechain === true) continue
    const content = record(line.message)?.content
    const blocks = Array.isArray(content) ? content.map(record) : []
    if (line.type === "assistant") {
      failure = line.isApiErrorMessage === true ? (text(line.error) ?? "error") : undefined
      answered = true
      stopped = false
      for (const block of blocks) {
        if (block?.type === "tool_use") {
          open.set(String(block.id), String(block.name))
          const input = record(block.input)
          const at = Harness.timestamp(line.timestamp)
          if (block.name === "ScheduleWakeup") {
            const delay = input?.delaySeconds
            // `stop` is how a loop is ended.
            loop =
              input?.stop === true
                ? undefined
                : typeof delay === "number" && at !== undefined
                  ? { until: at + delay * 1000 }
                  : {}
          }
          if (block.name === "CronCreate") {
            const until = input?.recurring === false && at !== undefined ? onceAt(text(input.cron), at) : undefined
            if (input?.recurring !== false) cron = {}
            else if (until !== undefined) cron = { until, once: text(input.prompt) }
          }
          if (block.name === "CronDelete") cron = undefined
        }
        if (block?.type === "text") question = asksSomething(block.text)
      }
      continue
    }
    for (const block of blocks) if (block?.type === "tool_result") open.delete(String(block.tool_use_id))
    const bare = typeof content === "string" ? content : text(blocks.find((block) => block?.type === "text")?.text)
    if (bare?.startsWith("[Request interrupted")) {
      stopped = true
      open.clear()
    }
    // A one-time timer that has fired is over.
    if (line.isMeta === true && cron?.once !== undefined && bare === cron.once) cron = undefined
    const said = line.isMeta === true || line.isCompactSummary === true ? undefined : Harness.typed(content)
    if (said === undefined) continue
    // The person has spoken since: what was open before is over.
    words = said
    question = stopped = answered = false
    failure = loop = cron = undefined
    open.clear()
  }
  return {
    title: made ?? given,
    words,
    choice: [...open.values()].some((name) => CHOICES.has(name)),
    pending: open.size > 0,
    failure,
    stopped,
    answered,
    wake: loop ?? cron,
    question,
    pr,
  }
}

/**
 * `status` is the tool's own: busy, idle, shell (its turn is over, background commands still run) or waiting. It is
 * undefined for a session no running program claims; then nothing waits, and nothing works.
 */
function whyOf(
  status: unknown,
  running: boolean,
  latest: Latest | undefined,
  now: number,
  reset?: number,
): Why {
  if (status === "waiting") return { state: "needs-you", reason: latest?.choice ? "question" : "permission" }
  if (running && latest?.choice) return { state: "needs-you", reason: "question" }
  if (status === "busy" || status === "shell") return { state: "works" }
  if (!latest) return { state: "unknown" }
  // Asleep only while a reset ahead is known; a limit whose end nobody knows has simply stopped it.
  if (latest.failure === "rate_limit")
    return {
      state: running && reset !== undefined && reset > now ? "sleeps" : "broke-off",
      reason: "limit",
      ...(reset === undefined ? {} : { until: reset }),
    }
  if (latest.failure === "authentication_failed") return { state: "needs-you", reason: "sign-in" }
  if (latest.failure) return { state: "broke-off", reason: "error" }
  if (latest.stopped) return { state: "broke-off", reason: "stopped" }
  // A tool still out: a running program waits for a yes; for a closed one nobody can tell what became of it.
  if (latest.pending) return running ? { state: "needs-you", reason: "permission" } : { state: "unknown" }
  if (running && latest.wake && (latest.wake.until === undefined || latest.wake.until > now))
    return { state: "sleeps", reason: "timer", ...(latest.wake.until === undefined ? {} : { until: latest.wake.until }) }
  if (latest.question) return { state: "needs-you", reason: "question" }
  return { state: latest.answered ? "done" : "unknown" }
}

/** Nothing to wait for and nothing running: these are folded away after a while, and only a few are kept. */
const over = (state: State) => state === "done" || state === "broke-off" || state === "unknown"

async function transcript(dir: string, cwd: string, sessionID: string) {
  const projects = path.join(dir, "projects")
  const name = `${sessionID}.jsonl`
  const likely = path.join(projects, cwd.replace(/[^a-zA-Z0-9]/g, "-"), name)
  if ((await modified(likely)) !== undefined) return likely
  for (const entry of await entries(projects)) {
    const file = path.join(projects, entry.name, name)
    if (entry.isDirectory() && (await modified(file)) !== undefined) return file
  }
}

async function claude(
  dirs: readonly string[],
  now: number,
  image: Image | undefined,
  resetAt: ScanInput["resetAt"],
): Promise<Agent[]> {
  const open: Agent[] = []
  const quiet: { file: string; id: string; at: number; registry: boolean; folder: string }[] = []
  const listed = new Set<string>()

  for (const dir of dirs) {
    const registry = path.join(dir, "sessions")
    const files = (await entries(registry)).filter((entry) => entry.name.endsWith(".json"))
    for (const entry of files) {
      const read = await small(path.join(registry, entry.name))
      const row = read === undefined ? undefined : record(Harness.lines(read.replace(/\n/g, " ")).next().value)
      const id = text(row?.sessionId)
      if (!row || !id) continue
      if (row.entrypoint === "openrho") listed.add(id)
      if (row.entrypoint === "openrho" || listed.has(id) || !(await running(row, /^(claude|node|bun)(\.exe)?$/i, image)))
        continue
      listed.add(id)
      const cwd = text(row.cwd) ?? ""
      const file = await transcript(dir, cwd, id)
      const at = file ? ((await modified(file)) ?? 0) : 0
      const opening = file ? await claudeOpening(file, at) : undefined
      const latest = file ? await latests(file, at, () => readLatest(file)) : undefined
      const why = whyOf(row.status, true, latest, now, resetAt?.(dir, now))
      const title =
        latest?.title ?? latest?.words ?? opening?.title ?? (row.nameSource === "user" ? text(row.name) : undefined)
      if (!title && over(why.state)) continue
      open.push({
        harness: "claude",
        id: `claude:${id}`,
        externalID: id,
        file,
        project: cwd,
        title,
        folder: dir,
        ...why,
        pr: latest?.pr,
        updatedAt: Number(row.statusUpdatedAt ?? row.updatedAt) || now,
      })
    }
    // One level only: helpers' transcripts lie deeper.
    for (const project of await entries(path.join(dir, "projects"))) {
      if (!project.isDirectory()) continue
      const folder = path.join(dir, "projects", project.name)
      for (const entry of await entries(folder)) {
        if (!entry.isFile() || !entry.name.endsWith(".jsonl")) continue
        const file = path.join(folder, entry.name)
        const at = await modified(file)
        if (at === undefined || now - at > RECENT_MS) continue
        quiet.push({ file, id: entry.name.slice(0, -".jsonl".length), at, registry: files.length > 0, folder: dir })
      }
    }
  }

  const rest: Agent[] = []
  for (const item of quiet.sort((a, b) => b.at - a.at)) {
    if (rest.length >= STOPPED_SHOWN) break
    if (listed.has(item.id)) continue
    const opening = await claudeOpening(item.file, item.at)
    if (opening.ours || !opening.title) continue
    listed.add(item.id)
    const latest = await latests(item.file, item.at, () => readLatest(item.file))
    rest.push({
      harness: "claude",
      id: `claude:${item.id}`,
      externalID: item.id,
      file: item.file,
      project: opening.project ?? "",
      title: latest.title ?? latest.words ?? opening.title,
      folder: item.folder,
      // Claude Code without the running-session file only shows itself by writing.
      ...(!item.registry && Harness.isLive(item.at, now)
        ? { state: "works" as const }
        : whyOf(undefined, false, latest, now)),
      pr: latest.pr,
      updatedAt: item.at,
    })
  }
  return [...open, ...rest]
}

function windows(line: Line, account: string | undefined, now: number): PlanWindow[] {
  const limits = record(record(line.payload)?.rate_limits)
  const asOf = Harness.timestamp(line.timestamp)
  if (!limits || asOf === undefined) return []
  return [limits.primary, limits.secondary].flatMap((value) => {
    const limit = record(value)
    const used = limit?.used_percent
    const minutes = limit?.window_minutes
    if (typeof used !== "number" || typeof minutes !== "number") return []
    const resetsAt =
      typeof limit?.resets_at === "number"
        ? limit.resets_at * 1000
        : typeof limit?.resets_in_seconds === "number"
          ? asOf + limit.resets_in_seconds * 1000
          : undefined
    const over = resetsAt !== undefined && resetsAt <= now
    return [
      {
        harness: "codex" as const,
        ...(account === undefined ? {} : { account }),
        window: minutes <= 360 ? ("five_hour" as const) : ("week" as const),
        ...(over ? {} : { leftPercent: Math.max(0, Math.min(100, Math.round(100 - used))), resetsAt }),
        asOf,
      },
    ]
  })
}

const payloadType = (line: Line) => String(record(line.payload)?.type)

const marksTurn = (line: Line) => ["task_started", "task_complete", "turn_aborted"].includes(payloadType(line))

/** The end of a rollout, far enough back to hold where the last turn began or ended. */
async function turnEnd(file: string) {
  const size = await fs.stat(file).then(
    (stat) => stat.size,
    () => 0,
  )
  for (let bytes = TAIL_BYTES; ; bytes *= 8) {
    const lines = await tail(file, bytes)
    if (bytes >= size || bytes >= MAX_TURN_BYTES || lines.some(marksTurn)) return lines
  }
}

/** Is a command still out: asked for, with no output yet? */
function calling(lines: readonly Line[]) {
  const out = new Set<string>()
  for (const line of lines) {
    const id = text(record(line.payload)?.call_id)
    if (!id) continue
    if (payloadType(line).endsWith("_call")) out.add(id)
    if (payloadType(line).endsWith("_output")) out.delete(id)
  }
  return out.size > 0
}

function codexWhy(input: {
  end: readonly Line[]
  turn: Line | undefined
  open: boolean
  at: number
  now: number
  quiet: number
  account: string | undefined
}): Why {
  const { turn, at, now } = input
  // Open and silent for too long: it may still run, or be long gone. The file does not say.
  if (input.open) return { state: now - at <= input.quiet ? "works" : "unknown" }
  if (!turn) return { state: "unknown" }
  if (record(turn.payload)?.type === "turn_aborted") return { state: "broke-off", reason: "stopped" }
  const limits = input.end.findLast((line) => record(record(line.payload)?.rate_limits)?.primary)
  const full = (limits ? windows(limits, input.account, now) : []).find((window) => window.leftPercent === 0)
  if (full?.resetsAt !== undefined) return { state: "sleeps", reason: "limit", until: full.resetsAt }
  if (now - at <= ASKED_MS && asksSomething(record(turn.payload)?.last_agent_message))
    return { state: "needs-you", reason: "question" }
  return { state: "done" }
}

/** Rollouts written in the last week, newest first. */
async function rollouts(dir: string, now: number) {
  const found: { file: string; at: number }[] = []
  const walk = async (folder: string, depth: number) => {
    for (const entry of await entries(folder)) {
      const full = path.join(folder, entry.name)
      if (entry.isDirectory() && depth > 0) await walk(full, depth - 1)
      if (!entry.isFile() || !entry.name.endsWith(".jsonl")) continue
      const at = await modified(full)
      if (at !== undefined && now - at <= 7 * RECENT_MS) found.push({ file: full, at })
    }
  }
  await walk(path.join(dir, "sessions"), 3)
  return found.sort((a, b) => b.at - a.at)
}

async function codex(dirs: readonly string[], now: number) {
  const agents: Agent[] = []
  const plans: PlanWindow[] = []
  let stopped = 0

  for (const dir of dirs) {
    const account = dirs.length > 1 ? path.basename(dir) : undefined
    let planned = false
    let looked = 0
    for (const { file, at } of await rollouts(dir, now)) {
      const recent = now - at <= RECENT_MS
      if (!recent && (planned || looked >= 20)) break
      const end = await ends(file, at, () => turnEnd(file))
      looked++
      if (!planned) {
        const line = end.findLast((entry) => record(record(entry.payload)?.rate_limits)?.primary)
        const found = line ? windows(line, account, now) : []
        planned = found.length > 0
        plans.push(...found)
      }
      if (!recent) continue
      const meta = await metas(file, at, () =>
        head(file, (line) => (line.type === "session_meta" ? record(line.payload) : undefined)),
      )
      const id = text(meta?.id)
      if (!id || record(meta?.source)?.subagent !== undefined) continue
      const turn = end.findLast(marksTurn)
      // A turn too long for the end we read has no mark in it: it is open if it is still writing.
      const open = turn ? record(turn.payload)?.type === "task_started" : Harness.isLive(at, now)
      const quiet = calling(end) ? OPEN_CALL_MS : OPEN_TURN_MS
      const why = codexWhy({ end, turn, open, at, now, quiet, account })
      const { title } = await openings(file, at, async () => ({
        title: await head(file, CodexHarness.typedText),
        ours: false,
      }))
      if (!title) continue
      // Only what is shown counts against the few stopped ones.
      if (over(why.state) && ++stopped > STOPPED_SHOWN) continue
      const newest = end.map(CodexHarness.typedText).findLast((words) => words !== undefined)
      agents.push({
        harness: "codex",
        id: `codex:${id}`,
        externalID: id,
        file,
        project: text(meta?.cwd) ?? "",
        title: newest ?? title,
        ...why,
        updatedAt: at,
      })
    }
  }
  return { agents, plans }
}

const small = async (file: string) => {
  const size = await fs.stat(file).then(
    (stat) => stat.size,
    () => Number.POSITIVE_INFINITY,
  )
  return size > MAX_RECORD_BYTES ? undefined : fs.readFile(file, "utf8").catch(() => undefined)
}

const json = async (file: string) => {
  const read = await small(file)
  if (read === undefined) return
  try {
    return JSON.parse(read) as unknown
  } catch {
    return
  }
}

/** Keeps the finished ones few, newest first. */
function fewFinished(agents: Agent[]) {
  let quiet = 0
  return agents
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .filter((agent) => !over(agent.state) || ++quiet <= STOPPED_SHOWN)
}

const LIMITED = /rate.?limit|usage limit|quota|\b429\b/i

function kimiWhy(open: boolean, ended: Line | undefined, at: number, now: number): Why {
  if (open) return { state: now - at <= OPEN_TURN_MS ? "works" : "unknown" }
  if (!ended) return { state: "unknown" }
  if (ended.reason === "failed" && LIMITED.test(JSON.stringify(ended.error) ?? ""))
    return { state: now - at <= ASKED_MS ? "sleeps" : "broke-off", reason: "limit" }
  if (ended.reason === "failed") return { state: "broke-off", reason: "error" }
  if (ended.reason === "cancelled" || ended.reason === "interrupted") return { state: "broke-off", reason: "stopped" }
  return { state: "done" }
}

/** Kimi Code: an index of sessions, each with `state.json` and the main agent's `wire.jsonl`. */
async function kimi(dirs: readonly string[], now: number) {
  const agents: Agent[] = []
  for (const dir of dirs) {
    const index = await fs.readFile(path.join(dir, "session_index.jsonl"), "utf8").catch(() => "")
    for (const row of Harness.lines(index)) {
      const id = text(row.sessionId)
      const folder = text(row.sessionDir)
      if (!id || !folder) continue
      const wire = path.join(folder, "agents", "main", "wire.jsonl")
      const at = await modified(wire)
      if (at === undefined || now - at > RECENT_MS) continue
      const state = record(await json(path.join(folder, "state.json")))
      if (state?.archived === true) continue
      let words: string | undefined
      let open = false
      let ended: Line | undefined
      for (const line of await ends(wire, at, () => tail(wire))) {
        if (line.type === "turn.prompt") {
          open = true
          ended = undefined
          if (record(line.origin)?.kind === "user") words = Harness.typed(line.input) ?? words
        }
        if (line.type === "turn.ended") {
          open = false
          ended = line
        }
      }
      const given = text(state?.title)
      const title = (given && given !== "New Session" ? Harness.titleFrom(given) : undefined) ?? words
      if (!title) continue
      agents.push({
        harness: "kimi",
        id: `kimi:${id}`,
        externalID: id,
        project: text(state?.cwd) ?? text(row.workDir) ?? "",
        title,
        ...kimiWhy(open, ended, at, now),
        updatedAt: at,
      })
    }
  }
  return fewFinished(agents)
}

const GROK_ASKS = new Set(["ask_user_question", "ask_user", "exit_plan_mode"])

/** Grok wraps what the person typed in its own tag. */
const unwrapped = (content: unknown) =>
  Array.isArray(content)
    ? content.map((part) => {
        const value = text(record(part)?.text)
        return value === undefined ? part : { type: "text", text: value.replace(/<\/?user_query>/g, "").trim() }
      })
    : content

/** Grok Build: `sessions/<folder>/<id>/` with `summary.json` and `chat_history.jsonl`; open ones are in a list. */
async function grok(dirs: readonly string[], now: number, image: Image | undefined) {
  const agents: Agent[] = []
  for (const dir of dirs) {
    const list = await json(path.join(dir, "active_sessions.json"))
    const live = new Set<string>()
    for (const value of Array.isArray(list) ? list : []) {
      const row = record(value)
      const id = text(row?.session_id)
      if (row && id && (await running(row, /^grok(\.exe)?$/i, image))) live.add(id)
    }
    const sessions = path.join(dir, "sessions")
    for (const project of await entries(sessions)) {
      if (!project.isDirectory()) continue
      for (const entry of await entries(path.join(sessions, project.name))) {
        if (!entry.isDirectory()) continue
        const folder = path.join(sessions, project.name, entry.name)
        const chat = path.join(folder, "chat_history.jsonl")
        const at = await modified(chat)
        if (at === undefined || (!live.has(entry.name) && now - at > RECENT_MS)) continue
        const summary = record(await json(path.join(folder, "summary.json")))
        const kind = text(summary?.session_kind)
        if (summary?.hidden === true || kind?.startsWith("subagent")) continue
        const items = await ends(chat, at, () => tail(chat))
        const said = items.findLast((item) => item.type === "user" && item.synthetic_reason === undefined)
        const title =
          Harness.titleFrom(text(summary?.generated_title) ?? "") ??
          Harness.typed(unwrapped(said?.content)) ??
          Harness.titleFrom(text(summary?.session_summary) ?? "")
        if (!title) continue
        const last = items.findLast((item) => ["user", "assistant", "tool_result"].includes(String(item.type)))
        const calls = last?.type === "assistant" && Array.isArray(last.tool_calls) ? last.tool_calls.map(record) : []
        // Its turn is over once it answered without asking for a tool. A closed session cannot be working.
        const answered = last?.type === "assistant" && calls.length === 0
        const why: Why = live.has(entry.name)
          ? calls.some((call) => GROK_ASKS.has(String(call?.name)))
            ? { state: "needs-you", reason: "question" }
            : !answered
              ? { state: "works" }
              : asksSomething(last.content)
                ? { state: "needs-you", reason: "question" }
                : { state: "done" }
          : { state: answered ? "done" : "unknown" }
        agents.push({
          harness: "grok",
          id: `grok:${entry.name}`,
          externalID: entry.name,
          project: text(record(summary?.info)?.cwd) ?? "",
          title,
          ...why,
          updatedAt: at,
        })
      }
    }
  }
  return fewFinished(agents)
}

// Who needs the person comes first, then who works, then who sleeps, then everything that is over.
const ORDER: Record<State, number> = { "needs-you": 0, works: 1, sleeps: 2, done: 3, "broke-off": 3, unknown: 3 }

export async function scan(input: ScanInput) {
  const now = input.now ?? Date.now()
  const dirs = await folders(input.home, input.env)
  const image = input.image ?? (process.platform === "win32" ? windowsImage : undefined)
  const [mine, theirs, kimis, groks] = await Promise.all([
    claude(dirs.claude, now, image, input.resetAt),
    codex(dirs.codex, now),
    kimi(dirs.kimi, now),
    grok(dirs.grok, now, image),
  ])
  return {
    folders: dirs,
    agents: [...mine, ...theirs.agents, ...kimis, ...groks].sort(
      (a, b) => ORDER[a.state] - ORDER[b.state] || b.updatedAt - a.updatedAt,
    ),
    plans: theirs.plans,
  }
}

const PLAN_EVERY_MS = 5 * 60_000
const PLAN_FOLDERS = 6

/**
 * Keeps each sign-in's last answer about its plan. Asking takes half a minute, so it happens behind the screen: a call
 * returns what is known now. A failed ask keeps the old answer, whose time says how old it is.
 */
export function keeper(read: (folder: string) => Promise<PlanWindow[]>) {
  const kept = new Map<string, { tried: number; windows: PlanWindow[]; busy: boolean }>()
  // One claude at a time: each is a whole program starting.
  let queue: Promise<unknown> = Promise.resolve()
  const ask = (dirs: readonly string[], now: number): PlanWindow[] => {
    const asked = dirs.slice(0, PLAN_FOLDERS)
    for (const dir of asked) {
      const known = kept.get(dir) ?? { tried: -Infinity, windows: [], busy: false }
      kept.set(dir, known)
      if (known.busy || now - known.tried < PLAN_EVERY_MS) continue
      known.busy = true
      known.tried = now
      queue = queue
        .then(() => read(dir))
        .then((windows) => {
          // An answer with no limits in it is no answer.
          if (windows.length === 0) throw new Error("no limits")
          known.windows = windows
        })
        .catch(() => {
          // An earlier answer stays, with its own time. Without one, say this sign-in is not known.
          if (known.windows.length === 0)
            known.windows = [{ harness: "claude", account: path.basename(dir), window: "five_hour", asOf: now }]
        })
        .finally(() => {
          known.busy = false
        })
    }
    const newest = new Map<string, PlanWindow>()
    for (const window of asked.flatMap((dir) => kept.get(dir)?.windows ?? [])) {
      const key = `${window.account ?? ""}:${window.window}`
      if (window.asOf >= (newest.get(key)?.asOf ?? 0)) newest.set(key, window)
    }
    // Past its reset, the old percent says nothing.
    return [...newest.values()].map((window) => {
      if (window.resetsAt === undefined || window.resetsAt > now) return window
      const { leftPercent: _, resetsAt: __, ...rest } = window
      return rest
    })
  }
  /** When a sign-in that is used up is fresh again. */
  const freshAt = (dir: string, now: number) =>
    kept.get(dir)?.windows.find((window) => window.leftPercent === 0 && (window.resetsAt ?? 0) > now)?.resetsAt
  return Object.assign(ask, { freshAt })
}
