export * as LocalModels from "./local-models.js"

/**
 * Models that run on this computer. Ollama and LM Studio run them for who has one, and this finds, starts and feeds
 * them; who has neither gets OpenRho's own runner (local-runner.ts), the same way. The library is Hugging Face's list of
 * GGUF files, asked only when the person looks.
 */
import type { LocalModel } from "@openrho/schema/local-model"
import type { MemoryDisk } from "@openrho/schema/memory-disk"
import { spawn } from "node:child_process"
import { existsSync } from "node:fs"
import { mkdir } from "node:fs/promises"
import { homedir } from "node:os"
import { join } from "node:path"
import { rediscover } from "../plugin/provider/local.js"
import { which } from "../util/which.js"
import { LocalModelError } from "./local-model-error.js"
import { LocalRunnerProgram } from "./local-runner-program.js"
import { LocalRunner } from "./local-runner.js"
import { total } from "./machine-memory.js"
import { MemoryDiskMeasure } from "./memory-disk-measure.js"

const HUB = "https://huggingface.co"
const WAIT_MS = 15_000

/** A month: a model changed more recently may still be in use, so it is not offered to clear. */
export const A_MONTH = 30 * 24 * 60 * 60 * 1000
const RUNNERS = {
  ollama: { name: "Ollama", origin: "http://127.0.0.1:11434", list: "/api/tags", site: "https://ollama.com/download" },
  lmstudio: {
    name: "LM Studio",
    origin: "http://127.0.0.1:1234",
    list: "/api/v1/models",
    site: "https://lmstudio.ai/download",
  },
} as const

type Runner = LocalModel.Runner["id"]
/** The programs of others, which answer at their own address. */
type Theirs = keyof typeof RUNNERS
type Json = Record<string, unknown>

export { LocalModelError }

const object = (value: unknown): Json =>
  value && typeof value === "object" && !Array.isArray(value) ? { ...value } : {}
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])
const text = (value: unknown) => (typeof value === "string" && value ? value : undefined)
const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : undefined)

/**
 * Whether a file of this size runs here. A model needs about a third more than its file; up to 40 % of the memory
 * leaves room for everything else, up to 60 % still works. The phone apps use the same rule.
 */
export function fit(bytes: number, memory: number): LocalModel.Fit {
  const needed = bytes * 1.35
  if (needed <= memory * 0.4) return "well"
  return needed <= memory * 0.6 ? "tight" : "no"
}

/** The programs' own places, by system. The first that is there is what starts it. */
export function places(runner: Theirs, system: NodeJS.Platform, home: string, local = join(home, "AppData", "Local")) {
  const ollama = {
    win32: [join(local, "Programs", "Ollama", "ollama app.exe"), join(local, "Programs", "Ollama", "ollama.exe")],
    darwin: ["/Applications/Ollama.app/Contents/Resources/ollama", "/usr/local/bin/ollama", "/opt/homebrew/bin/ollama"],
    linux: ["/usr/local/bin/ollama", "/usr/bin/ollama"],
  }
  const exe = system === "win32" ? "lms.exe" : "lms"
  const lms = [join(home, ".lmstudio", "bin", exe), join(home, ".cache", "lm-studio", "bin", exe)]
  if (runner === "lmstudio") return lms
  return system === "win32" || system === "darwin" ? ollama[system] : ollama.linux
}

const program = (runner: Theirs) =>
  places(runner, process.platform, homedir(), process.env.LOCALAPPDATA).find((file) => existsSync(file)) ??
  which(runner === "ollama" ? "ollama" : "lms") ??
  undefined

const seen = new Map<Theirs, number>()

async function running(runner: Theirs) {
  const spec = RUNNERS[runner]
  try {
    const answer = await fetch(spec.origin + spec.list, { signal: AbortSignal.timeout(1500) })
    // LM Studio can ask for a key; it runs all the same.
    if (answer.status === 401) return 0
    if (!answer.ok) return undefined
    const models = list(object(await answer.json()).models).length
    // Whoever looks here while a model arrives gets it in the lists now, not at the next round.
    if (seen.get(runner) !== models) rediscover(runner)
    seen.set(runner, models)
    return models
  } catch {
    return undefined
  }
}

export async function state(): Promise<LocalModel.State> {
  const runners = await Promise.all(
    (["ollama", "lmstudio"] as const).map(async (id): Promise<LocalModel.Runner> => {
      const models = await running(id)
      const { name, site } = RUNNERS[id]
      if (models !== undefined) return { id, name, site, state: "running", models }
      return { id, name, site, state: program(id) ? "stopped" : "missing", models: 0 }
    }),
  )
  const mine = await LocalRunner.models(LocalRunner.home())
  return {
    memory: total(),
    runners: [...runners, await ours(mine.length)],
    downloads: [...jobs.values()].map((job) => job.info),
    mine: mine.map((model) => ({ id: model.id, name: model.name, bytes: model.bytes, own: model.own })),
  }
}

const OURS = { id: "openrho", name: "OpenRho", site: "https://github.com/ggml-org/llama.cpp" } as const

/** Which of llama.cpp's builds this computer takes; looked up once. */
let builds: Promise<LocalRunnerProgram.Build[]> | undefined
const fitting = () => (builds ??= LocalRunnerProgram.here())

async function ours(models: number): Promise<LocalModel.Runner> {
  const root = LocalRunner.home()
  const found = await LocalRunnerProgram.installed(root)
  if (found) {
    if (!(await LocalRunner.running(root))) return { ...OURS, state: "stopped", models: 0, card: found.card }
    return { ...OURS, state: "running", models, card: found.card }
  }
  const best = (await fitting())[0]
  return {
    ...OURS,
    state: "missing",
    models,
    ...(best ? { bytes: LocalRunnerProgram.bytesOf(best), card: best.card } : {}),
  }
}

/** Where the runner's program is taken from; the pinned llama.cpp release unless a test says otherwise. */
export type Source = { readonly from?: string; readonly builds?: readonly LocalRunnerProgram.Build[] }

const bytesOf = (value: unknown) => count(value)

/** The models running on this computer right now, with what each takes. Ollama says; LM Studio does not. */
export async function loaded(): Promise<MemoryDisk.Model[]> {
  const answer = await fetch(`${RUNNERS.ollama.origin}/api/ps`, { signal: AbortSignal.timeout(1500) }).catch(
    () => undefined,
  )
  if (!answer?.ok) return []
  const models = list(object(await answer.json().catch(() => ({}))).models)
  return models.flatMap((value) => {
    const item = object(value)
    const id = text(item.model) ?? text(item.name)
    const size = bytesOf(item.size)
    if (!id || !size) return []
    return [{ id, name: id.replace(/:latest$/, ""), bytes: size, runner: "ollama" as const }]
  })
}

/**
 * The models downloaded here that Ollama would fetch again, with the room each takes: not one made here, and not one
 * changed in the last month, which a chat may still use. LM Studio keeps its own list and its own sizes.
 */
export async function downloaded(): Promise<MemoryDisk.Model[]> {
  if ((await running("ollama")) === undefined) return []
  const answer = await fetch(`${RUNNERS.ollama.origin}/api/tags`, { signal: AbortSignal.timeout(1500) }).catch(
    () => undefined,
  )
  if (!answer?.ok) return []
  const models = list(object(await answer.json().catch(() => ({}))).models)
  return models.flatMap((value) => {
    const item = object(value)
    const id = text(item.name) ?? text(item.model)
    const size = bytesOf(item.size)
    if (!id || !size) return []
    // `ollama create` names the model it was made from; a model imported from a file may carry none, so the page asks.
    if (text(object(item.details).parent_model)) return []
    // A model changed in the last month may still be in use; one whose date cannot be read is not offered either.
    const changed = Date.parse(text(item.modified_at) ?? "")
    if (!Number.isFinite(changed) || Date.now() - changed < A_MONTH) return []
    return [{ id, name: id.replace(/:latest$/, ""), bytes: size, runner: "ollama" as const }]
  })
}

/** Takes a model off this computer. It does not come back by itself: a chat has to download it again. */
export async function forget(model: string): Promise<void> {
  if ((await running("ollama")) === undefined) throw new LocalModelError("Ollama is not running.")
  const answer = await fetch(`${RUNNERS.ollama.origin}/api/delete`, {
    method: "DELETE",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model }),
    signal: AbortSignal.timeout(WAIT_MS),
  }).catch(() => undefined)
  if (!answer) throw new LocalModelError("Ollama does not answer. Are you online?")
  if (answer.status === 404) throw new LocalModelError("Ollama does not have that model any more.")
  if (!answer.ok) throw new LocalModelError(`Ollama answered with an error (${answer.status}).`)
  rediscover("ollama")
}

/** Starts a program that is installed, and answers once it does. */
export async function start(runner: Runner, source: Source = {}): Promise<void> {
  if (runner === "openrho") return startOurs(source)
  if ((await running(runner)) !== undefined) return
  const { name } = RUNNERS[runner]
  const file = program(runner)
  if (!file) throw new LocalModelError(`${name} is not on this computer.`)
  const args = runner === "lmstudio" ? ["server", "start"] : file.endsWith("app.exe") ? [] : ["serve"]
  const failed = await new Promise<Error | undefined>((resolve) => {
    const child = spawn(file, args, { detached: true, stdio: "ignore", windowsHide: true })
    child.once("error", resolve)
    child.once("spawn", () => {
      child.unref()
      resolve(undefined)
    })
  })
  if (failed) throw new LocalModelError(`${name} did not start: ${failed.message}`)

  for (const end = Date.now() + WAIT_MS; Date.now() < end; await new Promise((next) => setTimeout(next, 300))) {
    if ((await running(runner)) === undefined) continue
    rediscover(runner)
    return
  }
  throw new LocalModelError(`${name} was started but does not answer yet. Open it yourself and look what it says.`)
}

const PROGRAM = "openrho:program"

let installing: Promise<unknown> | undefined

/** One install at a time: two presses share it. */
function install(job: Job, source: Source, builds: readonly LocalRunnerProgram.Build[]) {
  // A runner of an earlier version may still be up: ended first, or it would go on being used.
  return (installing ??= LocalRunner.quit(LocalRunner.home())
    .then(() =>
      LocalRunnerProgram.install({
        root: LocalRunner.home(),
        builds,
        ...(source.from ? { from: source.from } : {}),
        signal: job.stop.signal,
        progress: (here) => progress(job, here, job.info.total),
      }),
    )
    .finally(() => (installing = undefined)))
}

async function buildsFor(source: Source) {
  const found = source.builds ?? (await fitting())
  if (!found.length) throw new LocalModelError("There is no build of the runner for this computer.")
  return found
}

/** Runs what is here; fetches it first when it is not, which goes on by itself like any download. */
async function startOurs(source: Source) {
  const root = LocalRunner.home()
  if (await LocalRunnerProgram.installed(root)) return void (await LocalRunner.start(root))
  if (jobs.get(PROGRAM)?.info.state === "running") return
  const builds = await buildsFor(source)
  const total = LocalRunnerProgram.bytesOf(builds[0]!)
  run(
    PROGRAM,
    { id: PROGRAM, runner: "openrho", model: "llama.cpp", size: builds[0]!.card, state: "running", done: 0, total },
    async (job) => {
      await install(job, source, builds)
      await LocalRunner.start(root)
    },
  )
}

/** Stops OpenRho's runner until it is started again. */
export async function quit() {
  await LocalRunner.quit(LocalRunner.home())
  rediscover("openrho")
}

/** A .gguf file of the person's own, for OpenRho's runner. */
export async function add(path: string) {
  const root = LocalRunner.home()
  await LocalRunner.addFile(root, path)
  await LocalRunner.ensure(root)
  rediscover("openrho")
}

/** Takes a model away from OpenRho's runner; a file it downloaded is deleted with it. */
export async function remove(model: string) {
  await LocalRunner.remove(LocalRunner.home(), model)
  rediscover("openrho")
}

async function hub(path: string) {
  const answer = await fetch(`${HUB}/api/${path}`, { signal: AbortSignal.timeout(WAIT_MS) }).catch(() => undefined)
  if (!answer) throw new LocalModelError("Hugging Face does not answer. Are you online?")
  if (answer.status === 404 || answer.status === 401) throw new LocalModelError("Hugging Face has no such model.")
  if (!answer.ok) throw new LocalModelError(`Hugging Face answered with an error (${answer.status}).`)
  return answer.json()
}

const TALKS = ["text-generation", "image-text-to-text", "any-to-any", "conversational"]

/** One entry of Hugging Face's list, or nothing for one that is not to talk with. */
export function entry(value: unknown, memory: number): LocalModel.Entry | undefined {
  const item = object(value)
  const id = text(item.id)
  const gguf = object(item.gguf)
  const template = text(gguf.chat_template)
  const task = text(item.pipeline_tag)
  if (!id || !/^[\w.-]+\/[\w.-]+$/.test(id) || (task ? !TALKS.includes(task) : !template)) return undefined
  const tags = list(item.tags).flatMap((tag) => text(tag) ?? [])
  const base = tags.flatMap((tag) => /^base_model:([\w.-]+\/[\w.-]+)$/.exec(tag)?.[1] ?? [])[0]
  const license = tags.find((tag) => tag.startsWith("license:"))?.slice("license:".length)
  const parameters = count(gguf.total)
  // Four and a bit bits for each number is the usual choice; the exact sizes come with the files.
  const bytes = parameters && Math.round(parameters * 0.6)
  const context = count(gguf.context_length)
  return {
    model: id,
    name: id.split("/")[1]!.replace(/[-_.]gguf$/i, ""),
    maker: (base ?? id).split("/")[0]!,
    by: id.split("/")[0]!,
    downloads: count(item.downloads) ?? 0,
    locked: item.gated !== undefined && item.gated !== false,
    images: task === "image-text-to-text" || task === "any-to-any",
    tools: !!template && /\btools\b/.test(template),
    ...(license ? { license } : {}),
    ...(context ? { context } : {}),
    ...(bytes ? { bytes, fit: fit(bytes, memory) } : {}),
  }
}

// Publishers whose files are put in front of somebody who asked for nothing by name. Which models they offer is theirs.
const KNOWN = ["Qwen", "unsloth", "ggml-org", "google", "ibm-granite", "bartowski", "lmstudio-community"]
const OPEN = ["apache-2.0", "mit"]

/** The most numbers a model may have and still run well: the inverse of `fit` at the usual size of a file. */
const largest = (memory: number) => Math.floor((memory * 0.4) / 1.35 / 0.6)

const offered = (item: LocalModel.Entry) => item.fit === "well" && item.tools && !item.locked

async function listing(filter: string) {
  const expand = ["gguf", "downloads", "pipeline_tag", "gated", "tags"].map((name) => `&expand[]=${name}`).join("")
  const found = await hub(`models?filter=gguf&sort=downloads&direction=-1&limit=40&search=${filter}${expand}`)
  return list(found).flatMap((item) => entry(item, total()) ?? [])
}

export async function search(query: string): Promise<LocalModel.Entry[]> {
  if (query.trim()) return listing(encodeURIComponent(query.trim()))
  // Nobody asked for these by name, and they are not what to put in front of everybody.
  const plain = (item: LocalModel.Entry) => !/uncensored|abliterat|heretic|nsfw/i.test(item.model)
  const used = (await listing("")).filter(plain)
  if (used.some(offered)) return used
  // Nothing of the most used runs well here: ask again for what this memory holds, so a new model needs no new program.
  const small = (await listing(`&num_parameters=max:${largest(total())}`)).filter(
    (item) => plain(item) && offered(item) && KNOWN.includes(item.by) && OPEN.includes(item.license ?? ""),
  )
  // One of each size, the most downloaded: the same model packed twice is no choice.
  return [...small.filter((item, at) => small.findIndex((other) => other.bytes === item.bytes) === at), ...used]
}

const SIZE = /(?:^|[-_./])((?:UD-)?(?:I?Q\d+(?:_[A-Z0-9]+)*|TQ\d_\d|MXFP4(?:_[A-Z0-9]+)*|BF16|F16|F32))(?=[-_./]|$)/i
const PART = /-\d{5}-of-(\d{5})(?=\.gguf$)/

type Sibling = { name: string; bytes: number; sha256: string | undefined }

/** A repository's files by the size they make up; a size cut into parts is all of them. */
function bySize(value: unknown) {
  const sizes = new Map<string, { bytes: number; parts: number; files: Sibling[] }>()

  for (const sibling of list(object(value).siblings)) {
    const file = object(sibling)
    const name = text(file.rfilename)
    const bytes = count(file.size)
    if (!name?.endsWith(".gguf") || !bytes || /mmproj|imatrix|(?:^|\/)mtp/i.test(name)) continue
    const size = SIZE.exec(name.split("/").at(-1)!.replace(PART, ""))?.[1]?.toUpperCase()
    if (!size) continue
    const parts = Number(PART.exec(name)?.[1] ?? 1)
    const known = sizes.get(size)
    if (known && parts === 1) continue
    const one = { name, bytes, sha256: text(object(file.lfs).sha256) }
    sizes.set(size, { bytes: (known?.bytes ?? 0) + bytes, parts, files: [...(known?.files ?? []), one] })
  }

  return sizes
}

/** The sizes a repository offers, smallest first, with the one to take marked. */
export function versions(value: unknown, memory: number): LocalModel.Version[] {
  const sizes = bySize(value)

  const all = [...sizes]
    .map(([size, item]) => ({ size, bytes: item.bytes, parts: item.parts, fit: fit(item.bytes, memory) }))
    .toSorted((a, b) => a.bytes - b.bytes)
  const usual = all.find((item) => item.size === "Q4_K_M" && item.fit !== "no")
  const best = usual ?? all.findLast((item) => item.fit === "well") ?? all.findLast((item) => item.fit === "tight")
  return all.map((item) => ({ ...item, best: item === best }))
}

const address = (model: string) => {
  if (!/^[\w.-]+\/[\w.-]+$/.test(model)) throw new LocalModelError("That is not a model's name on Hugging Face.")
  return model
}

export const files = async (model: string) => versions(await hub(`models/${address(model)}?blobs=true`), total())

type Job = {
  info: LocalModel.Download
  readonly stop: AbortController
  readonly began: number
  /** OpenRho's own: the folder a model that did not get here leaves behind. */
  readonly folder?: string
}

const jobs = new Map<string, Job>()

const gigabytes = (bytes: number) => `${(bytes / 1e9).toFixed(1)} GB`

/** Takes a job on: it goes on by itself, and ends as done, stopped or failed. */
function run(id: string, info: LocalModel.Download, work: (job: Job) => Promise<unknown>, folder?: string) {
  const job: Job = { info, stop: new AbortController(), began: Date.now(), ...(folder ? { folder } : {}) }
  jobs.set(id, job)
  void work(job).then(
    () => {
      job.info = { ...job.info, state: "done", done: job.info.total, left: 0 }
      rediscover(info.runner)
    },
    (error: unknown) => {
      const reason = error instanceof Error ? error.message : String(error)
      job.info = job.stop.signal.aborted ? { ...job.info, state: "stopped" } : { ...job.info, state: "failed", reason }
    },
  )
  return job.info
}

/** Lets the chosen program fetch the model. It goes on by itself; `state` says how far it is. */
export async function download(input: LocalModel.Get, source: Source = {}): Promise<LocalModel.Download> {
  const id = `${input.runner}:${address(input.model)}:${input.size}`
  const known = jobs.get(id)
  if (known?.info.state === "running") return known.info
  const listing = await hub(`models/${input.model}?blobs=true`)
  const version = versions(listing, total()).find((item) => item.size === input.size)
  if (!version) throw new LocalModelError("This model does not come in that size any more. Look at it again.")
  if (input.runner === "ollama" && version.parts > 1)
    throw new LocalModelError(
      "Ollama can't take a model that comes in several files. Choose a smaller one, or LM Studio.",
    )
  if (input.runner === "openrho") return ourDownload(id, input, listing, source)
  await room(
    process.env.OLLAMA_MODELS && input.runner === "ollama" ? process.env.OLLAMA_MODELS : homedir(),
    version.bytes,
  )
  if ((await running(input.runner)) === undefined) await start(input.runner)

  const info = { id, ...input, state: "running" as const, done: 0, total: version.bytes }
  return run(id, info, input.runner === "ollama" ? pull : fetchWithStudio)
}

async function room(path: string, bytes: number) {
  const free = (await MemoryDiskMeasure.disk(path))?.free
  if (free !== undefined && free < bytes * 1.05)
    throw new LocalModelError(`Not enough room: it needs ${gigabytes(bytes)}, and ${gigabytes(free)} are free.`)
}

/** What OpenRho's own runner fetches for a size: its files, and what lets it read pictures when there is one. */
function ourFiles(model: string, listing: unknown, size: string) {
  const revision = text(object(listing).sha) ?? "main"
  const remote = (file: Sibling): LocalRunner.Remote => {
    if (!file.sha256)
      throw new LocalModelError("Hugging Face gives no fingerprint for this file, so it is not fetched.")
    const path = file.name.split("/").map(encodeURIComponent).join("/")
    return {
      name: file.name,
      url: `${HUB}/${model}/resolve/${revision}/${path}`,
      bytes: file.bytes,
      sha256: file.sha256,
    }
  }
  const pictures = list(object(listing).siblings).flatMap((value) => {
    const file = object(value)
    const name = text(file.rfilename)
    const bytes = count(file.size)
    if (!name || !bytes || !/(?:^|\/)mmproj[^/]*\.gguf$/i.test(name)) return []
    return [{ name, bytes, sha256: text(object(file.lfs).sha256) }]
  })
  const mmproj = pictures.find((file) => /f16/i.test(file.name)) ?? pictures.toSorted((a, b) => a.bytes - b.bytes)[0]
  return {
    files: bySize(listing)
      .get(size)!
      .files.toSorted((a, b) => a.name.localeCompare(b.name))
      .map(remote),
    ...(mmproj ? { mmproj: remote(mmproj) } : {}),
  }
}

/** One press: the program when it is not here yet, then the model, then it runs. */
async function ourDownload(id: string, input: LocalModel.Get, listing: unknown, source: Source) {
  const root = LocalRunner.home()
  const wanted = ourFiles(input.model, listing, input.size)
  const builds = (await LocalRunnerProgram.installed(root)) ? undefined : await buildsFor(source)
  const before = builds ? LocalRunnerProgram.bytesOf(builds[0]!) : 0
  const bytes = [...wanted.files, ...(wanted.mmproj ? [wanted.mmproj] : [])].reduce((all, file) => all + file.bytes, 0)
  await mkdir(root, { recursive: true, mode: 0o700 })
  await room(root, before + bytes)

  const [by, repo] = input.model.split("/") as [string, string]
  const name = repo.replace(/[-_.]gguf$/i, "")
  const folder = `${by}.${name}.${input.size}`
  const info = { id, ...input, state: "running" as const, done: 0, total: before + bytes }

  return run(
    id,
    info,
    async (job) => {
      if (builds) await install(job, source, builds)
      await LocalRunner.bring(root, {
        id: folder,
        name: `${name} ${input.size}`,
        ...wanted,
        signal: job.stop.signal,
        progress: (here) => progress(job, before + here, before + bytes),
      })
      await LocalRunner.start(root)
    },
    folder,
  )
}

/** Stops a download. Ollama keeps what it has and goes on from there next time; LM Studio only stops in its own window. */
export function stop(id: string) {
  const job = jobs.get(id)
  if (!job) return
  if (job.info.state !== "running") {
    jobs.delete(id)
    // Taken off the list unfinished: what it left on the disk goes too.
    if (job.info.runner === "openrho" && job.info.state !== "done") return forgetParts(job.folder)
    return
  }
  if (job.info.runner === "lmstudio")
    throw new LocalModelError("LM Studio lets nobody else stop a download. Stop it in LM Studio's own window.")
  job.stop.abort()
}

/** `folder` is the model's; the program's own download has none. */
async function forgetParts(folder: string | undefined) {
  const root = LocalRunner.home()
  if (!installing) await LocalRunnerProgram.forget(root)
  if (!folder || (await LocalRunner.models(root)).some((model) => model.id === folder)) return
  await LocalRunner.discard(root, folder)
}

function progress(job: Job, done: number, total: number) {
  const seconds = (Date.now() - job.began) / 1000
  const speed = seconds > 3 ? done / seconds : undefined
  job.info = {
    ...job.info,
    done,
    total: Math.max(total, done),
    ...(speed ? { left: Math.round(Math.max(0, total - done) / speed) } : {}),
  }
}

async function pull(job: Job) {
  const answer = await fetch(`${RUNNERS.ollama.origin}/api/pull`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: `hf.co/${job.info.model}:${job.info.size}` }),
    signal: job.stop.signal,
  })
  const parts = new Map<string, { done: number; total: number }>()
  const expected = job.info.total
  let finished = false

  await lines(answer, (line) => {
    const said = object(JSON.parse(line))
    const error = text(said.error)
    if (error) throw new LocalModelError(`Ollama says: ${error}`)
    if (said.status === "success") finished = true
    const digest = text(said.digest)
    const total = count(said.total)
    if (!digest || !total) return
    parts.set(digest, { done: count(said.completed) ?? 0, total })
    const sum = (pick: (part: { done: number; total: number }) => number) =>
      [...parts.values()].reduce((all, part) => all + pick(part), 0)
    progress(
      job,
      sum((part) => part.done),
      Math.max(
        expected,
        sum((part) => part.total),
      ),
    )
  })
  if (!finished)
    throw new LocalModelError("Ollama stopped before the model was here. Try again: it goes on where it was.")
}

async function lines(answer: Response, each: (line: string) => void) {
  const reader = answer.body?.pipeThrough(new TextDecoderStream()).getReader()
  if (!reader) return
  let rest = ""
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    const all = (rest + part.value).split("\n")
    rest = all.pop() ?? ""
    for (const line of all) if (line.trim()) each(line)
  }
  if (rest.trim()) each(rest)
}

async function fetchWithStudio(job: Job) {
  const ask = async (path: string, body?: Json) => {
    const answer = await fetch(`${RUNNERS.lmstudio.origin}/api/v1/models/${path}`, {
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
      headers: { "content-type": "application/json" },
      signal: AbortSignal.timeout(WAIT_MS),
    })
    if (answer.status === 401)
      throw new LocalModelError(
        "LM Studio asks for a key. Switch that off in its server settings, or get the model there.",
      )
    if (answer.status === 404) throw new LocalModelError("This LM Studio is too old for that. Update it and try again.")
    if (!answer.ok) throw new LocalModelError(`LM Studio answered with an error (${answer.status}).`)
    return object(await answer.json())
  }
  const first = await ask("download", { model: `${HUB}/${job.info.model}`, quantization: job.info.size })
  if (first.status === "already_downloaded") return
  const id = text(first.job_id)
  if (!id) throw new LocalModelError("LM Studio did not say whether it started.")

  for (;;) {
    const now = await ask(`download/status/${encodeURIComponent(id)}`)
    if (now.status === "completed") return
    if (now.status === "failed")
      throw new LocalModelError("LM Studio could not get the model. Its own window says why.")
    progress(job, count(now.downloaded_bytes) ?? job.info.done, count(now.total_size_bytes) ?? job.info.total)
    await new Promise((next) => setTimeout(next, 1000))
  }
}
