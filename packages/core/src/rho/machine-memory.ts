export * as MachineMemory from "./machine-memory.js"

/**
 * How much memory this computer has left, and which chat's own programs hold it. "Left" is what the system says it can
 * give out, which is not `freemem()`: on Linux that leaves out the page cache it would hand back at once, and on macOS
 * it leaves out inactive and purgeable pages, which is most of what a Mac has free.
 *
 * A chat's own programs are the terminals it opened and everything started under them, plus every program that carries
 * the chat in its environment (the engine marks what it starts). Where the system does not tell which program is whose,
 * that chat holds nothing it can name, and says 0 rather than a guess.
 */
import { execFile } from "node:child_process"
import { readFile, readdir } from "node:fs/promises"
import { freemem, totalmem } from "node:os"
import { promisify } from "node:util"

/** What the engine puts in the environment of every program a chat starts, so the memory card can say what it holds. */
export const CHAT_VARIABLE = "OPENRHO_SESSION_ID"

const KILOBYTE = 1024
// The list costs a program of its own on Windows and macOS, on a computer that is short of memory already.
const PROGRAMS_EVERY_MS = 60_000
/** With more than this share left nobody is told anything (the app's memory-low.ts), so no program is listed. */
const LISTED_BELOW = 0.25
const DEEPEST = 64

const run = promisify(execFile)
// Every program's whole environment is more than the one megabyte a call may answer by default.
const PS = { timeout: 15_000, maxBuffer: 16 * 1024 * 1024 }

/** This computer's memory in bytes. */
export const total = () => totalmem()

/**
 * What this computer can still give out, in bytes: MemAvailable on Linux, free plus inactive, speculative and purgeable
 * pages on macOS, and free physical memory on Windows.
 */
export async function available(system: NodeJS.Platform = process.platform) {
  if (system === "linux") return (await linuxAvailable()) ?? freemem()
  if (system === "darwin") return (await macAvailable()) ?? freemem()
  return freemem()
}

async function linuxAvailable() {
  const meminfo = await readFile("/proc/meminfo", "utf8").catch(() => undefined)
  return meminfo === undefined ? undefined : memAvailable(meminfo)
}

/** MemAvailable in bytes. A kernel older than 3.14 has none: what can be given out is free memory plus the caches. */
export function memAvailable(meminfo: string) {
  const fields = new Map<string, number>()
  for (const [, name, value] of meminfo.matchAll(/^(\w+):\s+(\d+) kB$/gm)) fields.set(name, Number(value) * KILOBYTE)
  const known = fields.get("MemAvailable")
  if (known !== undefined) return known
  const free = fields.get("MemFree")
  if (free === undefined) return undefined
  return free + (fields.get("Buffers") ?? 0) + (fields.get("Cached") ?? 0)
}

async function macAvailable() {
  const { stdout } = await run("vm_stat").catch(() => ({ stdout: "" }))
  return stdout ? vmStatAvailable(stdout) : undefined
}

/** What `vm_stat` says can be given out: the free pages, the inactive ones, the speculative ones and the purgeable. */
export function vmStatAvailable(text: string) {
  const size = /page size of (\d+) bytes/.exec(text)?.[1]
  if (!size) return undefined
  const pages = (label: string) => Number(new RegExp(`^${label}:\\s+(\\d+)\\.`, "m").exec(text)?.[1] ?? 0)
  const free = pages("Pages free") + pages("Pages inactive") + pages("Pages speculative") + pages("Pages purgeable")
  return free * Number(size)
}

/** One program this computer runs, as much of it as is needed to say whose it is and how much it holds. */
export type Program = {
  readonly pid: number
  readonly parent: number
  /** Its resident memory in bytes. */
  readonly bytes: number
  /** The chat it carries in its environment, when the system tells. */
  readonly chat?: string
}

/** Every program this computer runs, with its parent and its memory. */
export async function programs(system: NodeJS.Platform = process.platform): Promise<Program[]> {
  if (system === "linux") return linuxPrograms()
  if (system === "darwin") return macPrograms()
  if (system === "win32") return windowsPrograms()
  return []
}

async function linuxPrograms() {
  const entries = await readdir("/proc").catch(() => [])
  const found: Program[] = []
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) continue
    const pid = Number(entry)
    const [stat, status] = await Promise.all([
      readFile(`/proc/${entry}/stat`, "utf8").catch(() => undefined),
      readFile(`/proc/${entry}/status`, "utf8").catch(() => undefined),
    ])
    if (!stat || !status) continue
    const fields = stat
      .slice(stat.lastIndexOf(")") + 1)
      .trim()
      .split(" ")
    const bytes = Number(/^VmRSS:\s+(\d+) kB$/m.exec(status)?.[1] ?? 0) * KILOBYTE
    // The environment of another user's program is not readable, and that program is nobody's chat here.
    const environment = await readFile(`/proc/${entry}/environ`, "utf8").catch(() => undefined)
    const chat = environment === undefined ? undefined : marked(environment)
    found.push({ pid, parent: Number(fields[1] ?? 0), bytes, ...(chat ? { chat } : {}) })
  }
  return found
}

async function macPrograms() {
  const [table, environments] = await Promise.all([
    run("ps", ["-axo", "pid=,ppid=,rss="], PS).catch(() => ({ stdout: "" })),
    // The environment follows each command line; only this user's programs show theirs.
    run("ps", ["-E", "-ww", "-axo", "pid=,command="], PS).catch(() => ({ stdout: "" })),
  ])
  const chats = macChats(environments.stdout)
  return table.stdout.split("\n").flatMap((line) => {
    const [pid, parent, rss] = line.trim().split(/\s+/)
    if (!pid || !parent || !rss) return []
    const chat = chats.get(Number(pid))
    return [{ pid: Number(pid), parent: Number(parent), bytes: Number(rss) * KILOBYTE, ...(chat ? { chat } : {}) }]
  })
}

/** The chat each program carries, from `ps -E`: the environment is written after its command, at the line's end. */
export function macChats(text: string) {
  const chats = new Map<number, string>()
  for (const line of text.split("\n")) {
    const pid = /^\s*(\d+)\s/.exec(line)?.[1]
    const chat = new RegExp(`(?:^| )${CHAT_VARIABLE}=(\\S+)`).exec(line.slice(line.length - 4096))?.[1]
    if (pid && chat) chats.set(Number(pid), chat)
  }
  return chats
}

async function windowsPrograms() {
  const { stdout } = await run(
    "powershell",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      "Get-CimInstance Win32_Process | ForEach-Object { '{0} {1} {2}' -f $_.ProcessId,$_.ParentProcessId,$_.WorkingSetSize }",
    ],
    { windowsHide: true, timeout: 15_000, maxBuffer: 16 * 1024 * 1024 },
  ).catch(() => ({ stdout: "" }))
  return windowsTable(stdout)
}

/** The three numbers each Windows program prints: its id, its parent's, and its memory in bytes. */
export function windowsTable(text: string) {
  return text.split("\n").flatMap((line) => {
    const [pid, parent, bytes] = line.trim().split(/\s+/)
    if (!pid || !parent || !bytes) return []
    if (!/^\d+$/.test(pid) || !/^\d+$/.test(parent) || !/^\d+$/.test(bytes)) return []
    return [{ pid: Number(pid), parent: Number(parent), bytes: Number(bytes) }]
  })
}

/** The chat a program's environment names, if it names one. */
function marked(environment: string) {
  for (const entry of environment.split("\0")) {
    if (entry.startsWith(`${CHAT_VARIABLE}=`)) return entry.slice(CHAT_VARIABLE.length + 1) || undefined
  }
  return undefined
}

/**
 * Each chat's own programs, summed. A program belongs to the nearest parent that is a chat's own (a terminal the chat
 * opened, or a program that carries the chat in its environment); the computer's own programs belong to nobody.
 */
export function byChat(
  list: readonly Program[],
  terminals: ReadonlyMap<number, string> = new Map(),
  engine = process.pid,
) {
  const known = new Map(list.map((program) => [program.pid, program]))
  const owner = new Map<number, string | undefined>()

  const find = (pid: number, depth = 0): string | undefined => {
    if (owner.has(pid)) return owner.get(pid)
    const program = known.get(pid)
    if (!program || depth > DEEPEST) return undefined
    const own = program.chat ?? terminals.get(pid)
    const found = own ?? (pid === engine ? undefined : find(program.parent, depth + 1))
    owner.set(pid, found)
    return found
  }

  const sums = new Map<string, number>()
  for (const program of list) {
    if (program.pid === engine) continue
    const chat = find(program.pid)
    if (chat === undefined) continue
    sums.set(chat, (sums.get(chat) ?? 0) + program.bytes)
  }
  return [...sums]
    .map(([id, bytes]) => ({ id, bytes }))
    .toSorted((left, right) => right.bytes - left.bytes || left.id.localeCompare(right.id))
}

let last: { at: number; list: Program[] } | undefined

async function programsNow() {
  const at = Date.now()
  if (last && at - last.at < PROGRAMS_EVERY_MS) return last.list
  const list = await programs()
  last = { at, list }
  return list
}

export type Snapshot = {
  readonly total: number
  readonly available: number
  readonly working: number
  readonly chats: readonly { readonly id: string; readonly bytes: number }[]
}

/**
 * The whole answer for one read. `working` is the chats running now; `terminals` maps each terminal's process to the
 * chat that opened it. Windows tells nothing about another program's environment, so its list is only read when there
 * is a terminal to follow, and a chat without one holds 0 there. Programs are listed only while memory runs low: the
 * app asks every ten seconds, and on Windows each list starts a PowerShell.
 */
export async function state(
  input: {
    readonly working: Iterable<string>
    readonly terminals?: ReadonlyMap<number, string>
  },
  read = { available: () => available(), programs: programsNow },
): Promise<Snapshot> {
  const terminals = input.terminals ?? new Map<number, string>()
  const all = totalmem()
  const left = await read.available()
  const needed = left < all * LISTED_BELOW && (process.platform !== "win32" || terminals.size > 0)

  return {
    total: all,
    available: Math.max(0, Math.min(Math.round(left), all)),
    working: [...input.working].length,
    chats: needed ? byChat(await read.programs(), terminals) : [],
  }
}
