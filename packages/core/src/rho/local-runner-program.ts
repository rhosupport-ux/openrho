export * as LocalRunnerProgram from "./local-runner-program.js"

/**
 * OpenRho's own runner is llama.cpp's server. This gets it: which build this computer takes, the download (which goes on
 * where it stopped, and counts only when its fingerprint matches), and a look whether the build sees the card.
 */
import { execFile } from "node:child_process"
import { createHash } from "node:crypto"
import { createReadStream } from "node:fs"
import { mkdir, open, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import { delimiter, dirname, join, relative } from "node:path"
import { promisify } from "node:util"
import { extraction } from "../ripgrep/release.js"
import { LocalModelError } from "./local-model-error.js"
import { FILES, VERSION } from "./local-runner-pins.js"
import { hardware } from "./this-computer.js"

const RELEASE = `https://github.com/ggml-org/llama.cpp/releases/download/${VERSION}`
const PROBE_MS = 60_000

export type Card = "cpu" | "cuda" | "vulkan" | "metal"
export type Pin = { readonly name: string; readonly bytes: number; readonly sha256: string }
export type Build = { readonly card: Card; readonly files: readonly Pin[] }
export type Installed = {
  readonly version: string
  readonly card: Card
  readonly program: string
  /** The builds that were tried first and left, with why. */
  readonly skipped: readonly string[]
}

const pinned = (name: string): Pin => ({ name, ...FILES[name]! })
const build = (card: Card, ...names: string[]): Build => ({ card, files: names.map(pinned) })

const linux = (name: string) => `llama-${VERSION}-bin-ubuntu-${name}.tar.gz`
const linuxCuda = (name: string) => [linux(`cuda-${name}`), `cudart-llama-${VERSION}-bin-ubuntu-cuda-${name}.tar.gz`]
const windows = (name: string) => `llama-${VERSION}-bin-win-${name}.zip`
const windowsCuda = (name: string) => [windows(`cuda-${name}`), `cudart-llama-bin-win-cuda-${name}.zip`]

/** The builds worth trying on this computer, the best first. `card` is the graphics card's name. */
export function builds(input: {
  readonly system: NodeJS.Platform
  readonly arch: string
  readonly card?: string
  readonly driver?: string
}): Build[] {
  const arm = input.arch === "arm64"
  if (!arm && input.arch !== "x64") return []
  // llama.cpp publishes no build for Macs with an Intel processor.
  if (input.system === "darwin") return arm ? [build("metal", `llama-${VERSION}-bin-macos-arm64.tar.gz`)] : []
  if (input.system !== "linux" && input.system !== "win32") return []

  const win = input.system === "win32"
  const nvidia = /nvidia|geforce|quadro|tesla/i.test(input.card ?? "")
  const graphics = nvidia || /radeon|\bamd\b|\bati\b|\bintel\b|\barc\b|adreno/i.test(input.card ?? "")
  // CUDA 13 needs a driver from 580 on, CUDA 12 one from 525 on. Without NVIDIA's driver there is no CUDA at all.
  const driver = nvidia ? Number.parseInt(input.driver ?? "", 10) || 0 : 0
  const older = win ? (arm ? [] : ["12.4-x64"]) : arm ? [] : ["12.8-x64"]
  const cuda = [...(driver >= 580 ? [`13.5-${input.arch}`] : []), ...(driver >= 525 ? older : [])]
  return [
    ...cuda.map((name) => build("cuda", ...(win ? windowsCuda(name) : linuxCuda(name)))),
    ...(graphics ? [build("vulkan", win ? windows(`vulkan-${input.arch}`) : linux(`vulkan-${input.arch}`))] : []),
    build("cpu", win ? windows(`cpu-${input.arch}`) : linux(input.arch)),
  ]
}

const run = promisify(execFile)

/** The builds for the computer this runs on. */
export async function here(): Promise<Build[]> {
  const card = (await hardware()).graphics?.name
  const driver = await run("nvidia-smi", ["--query-gpu=driver_version", "--format=csv,noheader"], {
    timeout: 3_000,
    windowsHide: true,
  }).then(
    (said) => said.stdout.split("\n")[0]?.trim(),
    () => undefined,
  )
  return builds({
    system: process.platform,
    arch: process.arch,
    ...(card ? { card } : {}),
    ...(driver ? { driver } : {}),
  })
}

export const bytesOf = (build: Build) => build.files.reduce((all, file) => all + file.bytes, 0)

const size = (file: string) =>
  stat(file).then(
    (found) => found.size,
    () => undefined,
  )

async function fingerprint(file: string) {
  const hash = createHash("sha256")
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest("hex")
}

/**
 * Puts the file at `url` at `to`. What an earlier try left in `to.part` is kept and added to. A file of the wrong
 * fingerprint is deleted: it is never left where something could run or load it.
 */
export async function fetchChecked(input: {
  readonly url: string
  readonly to: string
  readonly bytes: number
  readonly sha256: string
  readonly signal?: AbortSignal
  /** Bytes of this file that are here. */
  readonly progress?: (here: number) => void
}) {
  if ((await size(input.to)) === input.bytes && (await fingerprint(input.to)) === input.sha256)
    return input.progress?.(input.bytes)

  await mkdir(dirname(input.to), { recursive: true, mode: 0o700 })
  const part = `${input.to}.part`
  const kept = (await size(part)) ?? 0
  if (kept > input.bytes) await rm(part, { force: true })
  const have = kept > input.bytes ? 0 : kept

  if (have < input.bytes) {
    const answer = await fetch(input.url, {
      headers: have ? { range: `bytes=${have}-` } : {},
      ...(input.signal ? { signal: input.signal } : {}),
    })
    if (!answer.ok || !answer.body) throw new LocalModelError(`The download was refused (${answer.status}).`)
    // A server that sends the whole file again is written from the start.
    const goesOn = answer.status === 206
    const file = await open(part, goesOn ? "a" : "w", 0o600)
    let got = goesOn ? have : 0
    try {
      for await (const chunk of answer.body) {
        got += chunk.length
        if (got > input.bytes) break
        await file.write(chunk)
        input.progress?.(got)
      }
    } finally {
      await file.close()
    }
    if (got < input.bytes) throw new LocalModelError("The download stopped early. Try again: it goes on where it was.")
  }

  if ((await size(part)) !== input.bytes || (await fingerprint(part)) !== input.sha256) {
    await rm(part, { force: true })
    throw new LocalModelError("The downloaded file does not match its fingerprint. It was deleted.")
  }
  input.progress?.(input.bytes)
  await rename(part, input.to)
}

const PROGRAM = process.platform === "win32" ? "llama-server.exe" : "llama-server"

async function entries(folder: string): Promise<string[]> {
  const found = await readdir(folder, { withFileTypes: true })
  const inside = await Promise.all(
    found.map((entry) =>
      entry.isDirectory() ? entries(join(folder, entry.name)) : Promise.resolve([join(folder, entry.name)]),
    ),
  )
  return inside.flat()
}

/** The archives of one build unpacked into `folder`, every library beside the server, which is where it looks. */
async function unpack(archives: readonly string[], folder: string) {
  await rm(folder, { recursive: true, force: true })
  await mkdir(folder, { recursive: true, mode: 0o700 })
  for (const archive of archives) {
    const command = extraction(archive, folder, archive.endsWith(".zip") ? "zip" : "tar.gz")
    await run(command.command, command.args, { cwd: folder, windowsHide: true, maxBuffer: 1 << 24 })
  }
  const files = await entries(folder)
  const program = files.find((file) => file.endsWith(PROGRAM))
  if (!program) throw new LocalModelError("The download holds no llama-server.")
  const home = dirname(program)
  for (const file of files) {
    if (dirname(file) === home) continue
    await rename(file, join(home, file.slice(dirname(file).length + 1)))
  }
  return program
}

/** What a program is started with, so that it finds the libraries beside it. */
export function environment(program: string, extra: Record<string, string> = {}) {
  const folder = dirname(program)
  return {
    // llama.cpp takes settings from LLAMA_ARG_*: one the person set for another server would change ours unsaid.
    ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.toUpperCase().startsWith("LLAMA_ARG_"))),
    ...(process.platform === "linux"
      ? { LD_LIBRARY_PATH: [folder, process.env.LD_LIBRARY_PATH].filter(Boolean).join(delimiter) }
      : {}),
    ...extra,
  }
}

const DEVICE = { cuda: /^\s*CUDA\d+\s*:/m, vulkan: /^\s*Vulkan\d+\s*:/m }

/** Why this build will not do, or nothing when it will. llama.cpp runs on the processor without a word otherwise. */
async function unfit(program: string, card: Card) {
  const said = await run(program, ["--list-devices"], {
    cwd: dirname(program),
    env: environment(program),
    timeout: PROBE_MS,
    windowsHide: true,
  }).catch(() => undefined)
  if (!said) return "the program does not start"
  if (card === "cuda" || card === "vulkan")
    return DEVICE[card].test(`${said.stdout}\n${said.stderr}`) ? undefined : "the program does not see the card"
}

const marker = (root: string) => join(root, "installed.json")

export async function installed(root: string): Promise<Installed | undefined> {
  const found: { version: string; card: Card; program: string; skipped: string[] } | undefined = await readFile(
    marker(root),
    "utf8",
  )
    .then(JSON.parse)
    .catch(() => undefined)
  // One of an earlier pin does not count: the pinned one is fetched in its place.
  if (found?.version !== VERSION) return
  const program = join(root, found.program)
  if ((await size(program)) === undefined) return
  return { ...found, program }
}

/** What was downloaded to put the program here, finished or not, when the program is not here. */
export async function forget(root: string) {
  if (!(await installed(root))) await rm(join(root, "downloads"), { recursive: true, force: true })
}

/** Gets the first of these builds that runs here. */
export async function install(input: {
  readonly root: string
  readonly builds: readonly Build[]
  readonly from?: string
  readonly signal?: AbortSignal
  readonly progress?: (here: number, all: number) => void
}): Promise<Installed> {
  const skipped: string[] = []
  for (const candidate of input.builds) {
    const archives: string[] = []
    let before = 0
    for (const file of candidate.files) {
      const to = join(input.root, "downloads", file.name)
      const done = before
      await fetchChecked({
        url: `${input.from ?? RELEASE}/${file.name}`,
        to,
        bytes: file.bytes,
        sha256: file.sha256,
        ...(input.signal ? { signal: input.signal } : {}),
        progress: (got) => input.progress?.(done + got, bytesOf(candidate)),
      })
      before += file.bytes
      archives.push(to)
    }

    const folder = join(input.root, "program", `${VERSION}-${candidate.card}`)
    const program = await unpack(archives, folder)
    const why = await unfit(program, candidate.card)
    if (why) {
      skipped.push(`${candidate.card}: ${why}`)
      await rm(folder, { recursive: true, force: true })
      continue
    }
    const found = { version: VERSION, card: candidate.card, program: relative(input.root, program), skipped }
    await writeFile(marker(input.root), JSON.stringify(found), { mode: 0o600 })
    // The archives are not needed again, and neither is what an earlier pin left.
    await rm(join(input.root, "downloads"), { recursive: true, force: true })
    for (const name of await readdir(join(input.root, "program"))) {
      if (name !== `${VERSION}-${candidate.card}`)
        await rm(join(input.root, "program", name), { recursive: true, force: true }).catch(() => undefined)
    }
    return { ...found, program }
  }
  await rm(join(input.root, "downloads"), { recursive: true, force: true })
  throw new LocalModelError(
    skipped.length
      ? `The runner does not start on this computer (${skipped.join("; ")}).`
      : "There is no build of the runner for this computer.",
  )
}
