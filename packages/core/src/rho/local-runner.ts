export * as LocalRunner from "./local-runner.js"

/**
 * OpenRho's own runner: llama.cpp's server, started for this computer only, with the models it may load. It takes any of
 * them when a chat asks and lets it go again after a while without work. Nothing here limits what a model reads, thinks
 * or writes: those stay llama.cpp's and the model's own.
 */
import { execFile, execFileSync, spawn, type ChildProcess } from "node:child_process"
import { randomBytes } from "node:crypto"
import { readFileSync } from "node:fs"
import { mkdir, open, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import { createServer } from "node:net"
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path"
import { promisify } from "node:util"
import { Global } from "@openrho/util/global"
import { LocalModelError } from "./local-model-error.js"
import { LocalRunnerProgram } from "./local-runner-program.js"

/** Without work for this long, the loaded model leaves memory; the next question loads it again. */
const IDLE_SECONDS = 300
const START_MS = 60_000
const ANSWER_MS = 5_000

export const home = () => join(Global.Path.data, "local-runner")

export type Address = { readonly origin: string; readonly key: string }

export type Model = {
  readonly id: string
  readonly name: string
  /** The model's first file. */
  readonly file: string
  /** What lets it read pictures. */
  readonly mmproj?: string
  readonly bytes: number
  /** The person's own file: listed and forgotten, never deleted. */
  readonly own: boolean
}

/** `owner` is the engine that started the server `pid`. */
type State = {
  readonly pid?: number
  readonly owner?: number
  readonly port?: number
  readonly key?: string
  readonly off?: boolean
}

const folder = (root: string) => join(root, "models")
const registry = (root: string) => join(root, "models.json")
const preset = (root: string) => join(root, "models.ini")

const json = <A>(file: string, otherwise: A): Promise<A> =>
  readFile(file, "utf8")
    .then((text) => JSON.parse(text) as A)
    .catch(() => otherwise)

/** Written whole or not at all. */
async function save(file: string, value: unknown) {
  // Each writer its own file: a start and a change may write at the same moment.
  const next = `${file}.${randomBytes(4).toString("hex")}.new`
  await writeFile(next, typeof value === "string" ? value : JSON.stringify(value), { mode: 0o600 })
  await rename(next, file)
}

export const models = async (root: string) => (await json<{ models: Model[] }>(registry(root), { models: [] })).models

const there = (file: string) =>
  stat(file).then(
    (found) => found.isFile(),
    () => false,
  )

// llama.cpp's preset file ends a value at any ; or #, with no way to say one is part of a name.
const CUTS = /[;#\r\n]/

async function writePreset(root: string) {
  await mkdir(folder(root), { recursive: true, mode: 0o700 })
  const listed = await Promise.all(
    (await models(root)).map(async (model) => {
      if (!(await there(model.file))) return ""
      const written = (file: string) => (model.own ? file : relative(folder(root), file).replaceAll("\\", "/"))
      const mmproj = model.mmproj ? `mmproj = ${written(model.mmproj)}\n` : ""
      return `[${model.id}]\nmodel = ${written(model.file)}\n${mmproj}\n`
    }),
  )
  await save(preset(root), `version = 1\n\n${listed.join("")}`)
}

const queues = new Map<string, Promise<unknown>>()

/** One change to a list at a time. */
function inTurn<A>(root: string, work: () => Promise<A>): Promise<A> {
  const next = (queues.get(root) ?? Promise.resolve()).then(work, work)
  queues.set(
    root,
    next.catch(() => undefined),
  )
  return next
}

/** Saves the list and tells a running server. */
async function change(root: string, edit: (models: Model[]) => Model[]) {
  await mkdir(root, { recursive: true, mode: 0o700 })
  await save(registry(root), { models: edit(await models(root)) })
  await writePreset(root)
  broken.delete(root)
  // A server still coming up may have read the list before this change: told once it answers.
  await settled(root)
  const at = await running(root)
  if (at) await ask(at, "/models?reload=1").catch(() => undefined)
}

const ask = (at: Address, path: string) =>
  fetch(at.origin + path, {
    headers: { authorization: `Bearer ${at.key}` },
    signal: AbortSignal.timeout(ANSWER_MS),
  })

const address = (port: number, key: string): Address => ({ origin: `http://127.0.0.1:${port}`, key })

const children = new Map<string, { child: ChildProcess; at: Address }>()
const starting = new Map<string, Promise<Address>>()
/** Folders whose runner did not start: not tried again by itself until Start or a new list. */
const broken = new Set<string>()
/** Runners whose engine is gone, taken over by this one: ended when it ends. */
const adopted = new Map<string, number>()

/** Waits out a start that is under way, however it ends. */
const settled = (root: string) =>
  starting.get(root)?.then(
    () => undefined,
    () => undefined,
  )

const alive = (child: ChildProcess) => child.exitCode === null && child.signalCode === null

process.once("exit", () => {
  children.forEach((held) => held.child.kill())
  adopted.forEach((pid, root) => end(root, pid))
})

/** Asks the system for a process's command line. Linux has it in a file. */
const asking = (pid: number): readonly [string, string[]] =>
  process.platform === "win32"
    ? [
        "powershell",
        [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          `(Get-CimInstance Win32_Process -Filter "ProcessId=${pid}").CommandLine`,
        ],
      ]
    : // ps cuts a long line when it writes to no terminal, unless told twice to be wide.
      ["ps", ["-ww", "-o", "command=", "-p", String(pid)]]

const LOOK = { encoding: "utf8", windowsHide: true, timeout: ANSWER_MS } as const

const runsIt = (root: string, command: string) =>
  command.includes(join(root, "program") + sep) && command.includes("llama-server")

/** Numbers already found to run our program, by folder: not asked about again while they live. */
const seen = new Map<string, number>()

/** Whether the process with this number runs our program. The engine goes on while the system is asked. */
async function ourProgram(root: string, pid: number) {
  if (!lives(pid)) return false
  if (seen.get(root) === pid) return true
  const said =
    process.platform === "linux"
      ? readFile(`/proc/${pid}/cmdline`, "utf8")
      : promisify(execFile)(...asking(pid), LOOK).then((done) => done.stdout)
  const ours = await said.then(
    (command) => runsIt(root, command),
    // No such process, or the system will not say what it is: it is not taken for ours.
    () => false,
  )
  if (ours) seen.set(root, pid)
  return ours
}

/**
 * Ends a process known by its number alone. The system hands a dead one's number to the next, so it is looked at first,
 * and at once: nothing can be waited for while this program ends.
 */
function end(root: string, pid: number) {
  try {
    const command =
      process.platform === "linux" ? readFileSync(`/proc/${pid}/cmdline`, "utf8") : execFileSync(...asking(pid), LOOK)
    if (runsIt(root, command)) process.kill(pid)
  } catch {
    // No such process, or the system will not say what it is: it is left alone.
  }
}

function lives(pid: number) {
  try {
    return process.kill(pid, 0)
  } catch {
    return false
  }
}

/** Whether our server is what answers there. Ours turns a caller without the key away: nothing else is given it. */
async function answers(at: Address) {
  const bare = await fetch(`${at.origin}/v1/models`, { signal: AbortSignal.timeout(ANSWER_MS) }).then(
    (answer) => answer.status,
    () => undefined,
  )
  if (bare !== 401) return false
  return ask(at, "/v1/models")
    .then(async (answer) => answer.ok && Array.isArray(((await answer.json()) as { data?: unknown }).data))
    .catch(() => false)
}

/** The server that is up now: ours, or one an earlier run of this program left behind. */
export async function running(root: string): Promise<Address | undefined> {
  const ours = children.get(root)
  if (ours && alive(ours.child)) return ours.at
  const state = await json<State>(join(root, "state.json"), {})
  if (!state.pid || !state.port || !state.key) return
  // Before the port is believed: a stranger there could behave like our server.
  if (!(await ourProgram(root, state.pid))) return
  const at = address(state.port, state.key)
  if (!(await answers(at))) return
  // A living engine's runner is that engine's to end. One whose engine is gone becomes this one's.
  if (!(state.owner && lives(state.owner))) {
    adopted.set(root, state.pid)
    await save(join(root, "state.json"), { ...state, owner: process.pid })
  }
  return at
}

const freePort = () =>
  new Promise<number>((done, fail) => {
    const probe = createServer()
    probe.once("error", fail)
    probe.listen(0, "127.0.0.1", () => {
      const at = probe.address()
      probe.close(() => (at && typeof at === "object" ? done(at.port) : fail(new Error("no free port"))))
    })
  })

async function launch(root: string): Promise<Address> {
  const found = await LocalRunnerProgram.installed(root)
  if (!found) throw new LocalModelError("OpenRho's runner is not on this computer yet.")
  await writePreset(root)
  const port = await freePort()
  const key = randomBytes(24).toString("base64url")
  const at = address(port, key)
  const log = await open(join(root, "server.log"), "w", 0o600)
  const child = spawn(
    found.program,
    [
      ...["--host", "127.0.0.1", "--port", String(port)],
      ...["--models-preset", preset(root)],
      ...["--sleep-idle-seconds", String(IDLE_SECONDS)],
      "--no-ui",
    ],
    {
      cwd: folder(root),
      // In the environment, not the command line: every program on the computer can read a command line.
      env: LocalRunnerProgram.environment(found.program, { LLAMA_API_KEY: key }),
      stdio: ["ignore", log.fd, log.fd],
      windowsHide: true,
    },
  )
  const failed = new Promise<boolean>((done) => {
    child.once("error", () => done(true))
    child.once("exit", () => done(true))
  })
  await log.close()
  child.unref()
  children.set(root, { child, at })
  await save(join(root, "state.json"), { pid: child.pid, owner: process.pid, port, key })

  for (const end = Date.now() + START_MS; Date.now() < end; ) {
    if (await answers(at)) return at
    if (await Promise.race([failed, new Promise<boolean>((next) => setTimeout(() => next(false), 150))])) break
  }
  child.kill()
  children.delete(root)
  throw new LocalModelError(`OpenRho's runner did not start. What it said is in ${join(root, "server.log")}`)
}

export function start(root: string): Promise<Address> {
  const known = starting.get(root)
  if (known) return known
  broken.delete(root)
  const work = running(root)
    .then((at) => at ?? launch(root))
    .catch((error: unknown) => {
      broken.add(root)
      throw error
    })
    .finally(() => starting.delete(root))
  starting.set(root, work)
  return work
}

/** Starts it when there is something to run and the person has not stopped it. */
export async function ensure(root: string): Promise<Address | undefined> {
  await settled(root)
  const at = await running(root)
  if (at) return at
  if (broken.has(root) || (await json<State>(join(root, "state.json"), {})).off) return
  if (!(await LocalRunnerProgram.installed(root)) || !(await models(root)).length) return
  return start(root).catch(() => undefined)
}

export async function quit(root: string) {
  await settled(root)
  const ours = children.get(root)
  const left = (await json<State>(join(root, "state.json"), {})).pid
  if (ours && alive(ours.child)) {
    const gone = new Promise((done) => ours.child.once("exit", done))
    ours.child.kill()
    await gone
  }
  // Left by an earlier run: ended if the number is still our program's, else only forgotten.
  if (!ours && left) end(root, left)
  children.delete(root)
  adopted.delete(root)
  seen.delete(root)
  if (await LocalRunnerProgram.installed(root)) await save(join(root, "state.json"), { off: true })
}

async function isGguf(file: string) {
  const handle = await open(file, "r")
  try {
    const first = Buffer.alloc(4)
    await handle.read(first, 0, 4, 0)
    return first.toString("latin1") === "GGUF"
  } finally {
    await handle.close()
  }
}

const safe = (name: string) => name.replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "model"

/** A .gguf file the person picked. It stays where it is. */
export async function addFile(root: string, picked: string): Promise<Model> {
  if (!isAbsolute(picked)) throw new LocalModelError("Give the file's whole path.")
  const file = resolve(picked)
  if (!/\.gguf$/i.test(file)) throw new LocalModelError("That is not a .gguf file.")
  if (CUTS.test(file))
    throw new LocalModelError("The runner cannot open a file with ; or # in its name or folder. Rename it first.")
  if (!(await there(file))) throw new LocalModelError("There is no file there.")
  if (!(await isGguf(file))) throw new LocalModelError("That file is not a GGUF model.")
  const name = basename(file).replace(/\.gguf$/i, "")
  const bytes = (await stat(file)).size

  return inTurn(root, async () => {
    const all = await models(root)
    const same = all.find((model) => model.file === file)
    if (same) return same
    const taken = new Set(all.map((model) => model.id))
    const plain = `own.${safe(name)}`
    let id = plain
    for (let next = 2; taken.has(id); next++) id = `${plain}-${next}`
    const model: Model = { id, name, file, bytes, own: true }
    await change(root, (known) => [...known, model])
    return model
  })
}

export type Remote = { readonly name: string; readonly url: string; readonly bytes: number; readonly sha256: string }

/** Fetches a model into the runner's own folder and lists it. */
export async function bring(
  root: string,
  input: {
    readonly id: string
    readonly name: string
    /** The model's files, the first one first. */
    readonly files: readonly Remote[]
    readonly mmproj?: Remote
    readonly signal?: AbortSignal
    readonly progress?: (here: number) => void
  },
): Promise<Model> {
  const id = safe(input.id)
  const all = [...input.files, ...(input.mmproj ? [input.mmproj] : [])]
  const into = (remote: Remote) => join(folder(root), id, safe(basename(remote.name)))
  let before = 0
  for (const remote of all) {
    const done = before
    await LocalRunnerProgram.fetchChecked({
      url: remote.url,
      to: into(remote),
      bytes: remote.bytes,
      sha256: remote.sha256,
      ...(input.signal ? { signal: input.signal } : {}),
      progress: (here) => input.progress?.(done + here),
    })
    before += remote.bytes
  }
  const model: Model = {
    id,
    name: input.name,
    file: into(input.files[0]!),
    ...(input.mmproj ? { mmproj: into(input.mmproj) } : {}),
    bytes: before,
    own: false,
  }
  await inTurn(root, () => change(root, (known) => [...known.filter((item) => item.id !== id), model]))
  return model
}

const inside = (root: string, path: string) => {
  const from = relative(folder(root), path)
  return !!from && !from.startsWith("..") && !isAbsolute(from)
}

/** Takes what a download left of a model, finished or not. */
export async function discard(root: string, id: string) {
  const path = join(folder(root), safe(id))
  // The server lets a file go a moment after it is told the model is gone; Windows keeps it locked until then.
  if (inside(root, path)) await rm(path, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 })
}

/** Off the list; our own download is deleted with it, a file of the person's is left alone. */
export async function remove(root: string, id: string) {
  const model = await inTurn(root, async () => {
    const found = (await models(root)).find((item) => item.id === id)
    if (found) await change(root, (known) => known.filter((item) => item.id !== id))
    return found
  })
  if (model && !model.own) await discard(root, model.id)
}
