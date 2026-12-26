export * as ThisComputer from "./this-computer.js"

/**
 * What this computer can carry, and what to say when it cannot: memory, processor, graphics and disk as the system
 * tells them, one verdict, and the ways on: the person's own key first, then RHOBEAR where its connector really lists a
 * tool for this kind of work.
 */
import { execFile } from "node:child_process"
import { readFileSync, readdirSync, statfsSync } from "node:fs"
import { cpus, freemem, homedir, totalmem } from "node:os"
import { join } from "node:path"
import { fit } from "./local-models.js"

export const KINDS = ["language_model", "picture", "video", "3d", "speech_to_text", "other"] as const
export type Kind = (typeof KINDS)[number]
export type VerdictLevel = "well" | "tight" | "no" | "not_known"

export interface Graphics {
  readonly name?: string
  readonly memoryBytes?: number
}

export interface Facts {
  readonly memory: { readonly totalBytes: number; readonly freeBytes: number }
  readonly cores: number
  /** Absent when the system did not say. Never a guess. */
  readonly graphics?: Graphics
  readonly diskFreeBytes?: number
}

export interface Ask {
  readonly kind: Kind
  /** For `language_model`: the model file's size. */
  readonly fileSizeBytes?: number
  /** For every other kind: the memory its own page says it needs. */
  readonly memoryBytes?: number
}

export interface Verdict {
  readonly level: VerdictLevel
  /** `no`: the memory a computer must have for this. `tight`: the memory from which it runs well. */
  readonly needsBytes?: number
  /** The memory of this computer that counts for it. */
  readonly hasBytes?: number
  /** It is the graphics card's memory that counts. */
  readonly graphics?: boolean
}

/** Kinds that run on the graphics card where a computer has one with memory of its own. */
const ON_GRAPHICS = new Set<Kind>(["picture", "video", "3d"])

/**
 * A language model's file goes by `fit`, the rule local models use. Other work goes by the memory its own page asks for,
 * held against the graphics card's where that is what does it.
 */
export function verdict(ask: Ask, facts: Pick<Facts, "memory" | "graphics">, platform = process.platform): Verdict {
  const total = facts.memory.totalBytes
  if (ask.kind === "language_model") {
    if (!ask.fileSizeBytes) return { level: "not_known" }
    const level = fit(ask.fileSizeBytes, total)
    // What `fit` asks for, as the size of the whole memory: it takes at most 60 % of it, and 40 % to run well.
    const needsBytes = Math.round((ask.fileSizeBytes * 1.35) / (level === "no" ? 0.6 : 0.4))
    return { level, needsBytes, hasBytes: total }
  }
  if (!ask.memoryBytes) return { level: "not_known" }
  if (!ON_GRAPHICS.has(ask.kind)) return against(ask.memoryBytes, total)
  if (facts.graphics?.memoryBytes) return { ...against(ask.memoryBytes, facts.graphics.memoryBytes), graphics: true }
  // Apple's chips share the memory. Elsewhere a card whose memory nobody says is not known, unless even all of it is too little.
  const all = against(ask.memoryBytes, total)
  return platform === "darwin" || all.level === "no" ? all : { level: "not_known" }
}

const against = (needs: number, has: number): Verdict => {
  if (needs > has) return { level: "no", needsBytes: needs, hasBytes: has }
  const well = Math.round(needs / 0.8)
  return { level: well <= has ? "well" : "tight", needsBytes: well, hasBytes: has }
}

const UNITS = ["", "k", "m", "g", "t"]

// Without a unit a number can only be bytes, and no heavy job is this small: "24" was meant as something else.
const LEAST_BYTES = 1_000_000

const size = (value: string | number, thousand: number): number | undefined => {
  if (typeof value === "number") return Number.isFinite(value) && value >= LEAST_BYTES ? Math.round(value) : undefined
  const match = /^\s*(\d+(?:\.\d+)?)\s*(?:([kmgt]?)(i?)b)?\s*$/i.exec(value)
  if (!match) return undefined
  if (match[2] === undefined) return size(Number(match[1]), thousand)
  const bytes = Math.round(
    Number(match[1]) * (match[3] ? 1024 : thousand) ** UNITS.indexOf((match[2] ?? "").toLowerCase()),
  )
  return Number.isFinite(bytes) && bytes > 0 ? bytes : undefined
}

/** A file's size as a person or a model writes it: `4.7 GB`, `4.7 GiB`, `4700000000`. */
export const bytes = (value: string | number) => size(value, 1000)

/** Memory as a person means it: `24 GB` of memory is 24 GiB, unlike a file's decimal size. */
export const memoryBytes = (value: string | number) => size(value, 1024)

/** Memory in whole gigabytes, with one decimal below 10 so a small need does not read as nothing. */
export function gigabytes(value: number) {
  const size = value / 1024 ** 3
  return size >= 10 ? Math.round(size) : Math.round(size * 10) / 10
}

/**
 * The two numbers a card shows for a verdict. The need rounds up to a tenth and the memory rounds as the facts line
 * does, so a need of 16.34 GB on a 16 GB computer reads "about 16.4 GB, yours has 16", never "16, yours has 16".
 */
export function verdictGigabytes(verdict: Pick<Verdict, "needsBytes" | "hasBytes">): {
  readonly needsGb?: number
  readonly hasGb?: number
} {
  if (verdict.needsBytes === undefined || verdict.hasBytes === undefined) return {}
  const hasGb = gigabytes(verdict.hasBytes)
  const need = Math.ceil((verdict.needsBytes / 1024 ** 3) * 10) / 10
  return { needsGb: Math.max(need, Math.round((hasGb + 0.1) * 10) / 10), hasGb }
}

export const dollars = (value: number) => `$${value.toFixed(2)}`

/** The first display a system profiler JSON names, with its VRAM when that is there. */
export function macGraphics(text: string): Graphics | undefined {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return
  }
  const rows =
    value && typeof value === "object" ? (value as { SPDisplaysDataType?: unknown }).SPDisplaysDataType : undefined
  if (!Array.isArray(rows)) return
  const row = rows.find((item) => item && typeof item === "object") as Record<string, unknown> | undefined
  if (!row) return
  const name = textOf(row._name) ?? textOf(row.sppci_model)
  const memory = systemSize(row.spdisplays_vram) ?? systemSize(row.spdisplays_vram_shared)
  if (!name && memory === undefined) return
  return { ...(name ? { name } : {}), ...(memory ? { memoryBytes: memory } : {}) }
}

/** The name of Windows' graphics card. Its memory number is wrong from 4 GB on, so it is never read. */
export function windowsGraphics(text: string): Graphics | undefined {
  const names = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
  // A computer with a card of its own beside the processor's is meant by the card.
  const name = names.find((item) => /nvidia|geforce|radeon|\barc\b/i.test(item)) ?? names[0]
  return name ? { name } : undefined
}

/** One `name, MiB` line from nvidia-smi. */
export function nvidiaGraphics(text: string): Graphics | undefined {
  const line = text
    .split("\n")
    .map((part) => part.trim())
    .find(Boolean)
  if (!line) return
  const [name, memory] = line.split(",").map((part) => part.trim())
  if (!name) return
  const mib = Number(memory)
  return { name, ...(Number.isFinite(mib) && mib > 0 ? { memoryBytes: Math.round(mib * 1024 ** 2) } : {}) }
}

const DISPLAY_CLASSES = [/VGA compatible controller/i, /3D controller/i, /Display controller/i]

/** The first display controller in `lspci -mm`; its VRAM only when sysfs gave it. */
export function lspciGraphics(text: string, memoryBytes?: number): Graphics | undefined {
  for (const line of text.split("\n")) {
    const fields = [...line.matchAll(/"([^"]*)"/g)].map((match) => match[1]!)
    if (fields.length < 3 || !DISPLAY_CLASSES.some((kind) => kind.test(fields[0]!))) continue
    const name = fields[2]!.toLowerCase().includes(fields[1]!.toLowerCase()) ? fields[2] : `${fields[1]} ${fields[2]}`
    if (name) return { name, ...(memoryBytes ? { memoryBytes } : {}) }
  }
}

const textOf = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : undefined)

// A system profiler says "4 GB" for 4 GiB of VRAM, unlike a model file's decimal size.
const systemSize = (value: unknown) => {
  if (typeof value !== "string") return
  const match = /^\s*([\d.]+)\s*([gm]b)\s*$/i.exec(value)
  const amount = Number(match?.[1])
  if (!match || !Number.isFinite(amount) || amount <= 0) return
  return Math.round(amount * (match[2]!.toLowerCase() === "gb" ? 1024 ** 3 : 1024 ** 2))
}

const COMMAND_TIMEOUT_MS = 3_000

function run(file: string, args: readonly string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    // windowsHide: a command read here never flashes a console window in front of the person.
    execFile(file, args, { timeout: COMMAND_TIMEOUT_MS, windowsHide: true, maxBuffer: 1 << 20 }, (error, stdout) =>
      error ? reject(error) : resolve(stdout),
    )
  })
}

function linuxFreeMemory() {
  try {
    const match = /^MemAvailable:\s+(\d+)\s+kB$/m.exec(readFileSync("/proc/meminfo", "utf8"))
    const kb = Number(match?.[1])
    return Number.isFinite(kb) && kb > 0 ? kb * 1024 : undefined
  } catch {
    return
  }
}

function diskFree() {
  try {
    const stats = statfsSync(homedir())
    return stats.bavail * stats.bsize
  } catch {
    return
  }
}

function amdMemory() {
  try {
    for (const name of readdirSync("/sys/class/drm")) {
      if (!/^card\d+$/.test(name)) continue
      try {
        const value = Number(readFileSync(join("/sys/class/drm", name, "device", "mem_info_vram_total"), "utf8").trim())
        if (Number.isFinite(value) && value > 0) return value
      } catch {
        continue
      }
    }
  } catch {
    return
  }
}

async function readGraphics(platform: NodeJS.Platform): Promise<Graphics | undefined> {
  if (platform === "darwin") {
    const text = await run("system_profiler", ["SPDisplaysDataType", "-json"]).catch(() => undefined)
    return text ? macGraphics(text) : undefined
  }
  const nvidiaCard = run("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"]).catch(
    () => undefined,
  )
  if (platform === "win32") {
    const [nvidia, names] = await Promise.all([
      nvidiaCard,
      run("powershell.exe", [
        "-NoProfile",
        "-NonInteractive",
        "-Command",
        "Get-CimInstance Win32_VideoController | ForEach-Object Name",
      ]).catch(() => undefined),
    ])
    return (nvidia ? nvidiaGraphics(nvidia) : undefined) ?? (names ? windowsGraphics(names) : undefined)
  }
  const [nvidia, lspci] = await Promise.all([nvidiaCard, run("lspci", ["-mm"]).catch(() => undefined)])
  const fromNvidia = nvidia ? nvidiaGraphics(nvidia) : undefined
  if (fromNvidia) return fromNvidia
  return lspci ? lspciGraphics(lspci, amdMemory()) : undefined
}

let card: Promise<Graphics | undefined> | undefined

/** This computer now. The graphics card is read once; free memory and free disk move, so they are read each time. */
export async function hardware(platform: NodeJS.Platform = process.platform): Promise<Facts> {
  card ??= readGraphics(platform).catch(() => undefined)
  const graphics = await card
  const disk = diskFree()
  return {
    memory: { totalBytes: totalmem(), freeBytes: (platform === "linux" ? linuxFreeMemory() : undefined) ?? freemem() },
    cores: cpus().length,
    ...(graphics ? { graphics } : {}),
    ...(disk ? { diskFreeBytes: disk } : {}),
  }
}

/** Our connector's tools that do this kind of work, best first, by the names it lists them. */
const TOOLS: Record<Kind, readonly string[]> = {
  language_model: [],
  picture: ["image.generate"],
  video: [],
  "3d": ["shaperho.make", "asset3d.generate", "asset3d.draft"],
  speech_to_text: ["speech.transcribe"],
  other: [],
}

export interface ConnectorTool {
  readonly name: string
  readonly meta?: Record<string, unknown>
}

export type Ours =
  | { readonly state: "ready"; readonly tool: string; readonly priceUsd?: number }
  /** Our hosted models, for a language model that is too big for here. */
  | { readonly state: "models" }
  | { readonly state: "signed_out" }
  | { readonly state: "no_tool" }

/** What RHOBEAR really has for this kind right now; nothing is claimed for a kind it does not bring. */
export function offer(
  kind: Kind,
  input: {
    readonly signedIn: boolean
    readonly tools: readonly ConnectorTool[]
    readonly models: readonly ModelLike[]
  },
): Ours {
  const sold = kind === "language_model" || TOOLS[kind].length > 0
  if (!sold) return { state: "no_tool" }
  if (!input.signedIn) return { state: "signed_out" }
  if (kind === "language_model")
    return { state: input.models.some((item) => item.providerID === OURS) ? "models" : "no_tool" }
  const tool = TOOLS[kind]
    .map((name) => input.tools.find((item) => item.name.replaceAll("_", ".") === name))
    .find((item) => item !== undefined && listing(item).available !== false)
  if (!tool) return { state: "no_tool" }
  const price = listing(tool).price_usd
  return {
    state: "ready",
    tool: tool.name,
    ...(typeof price === "number" && Number.isFinite(price) && price >= 0 ? { priceUsd: price } : {}),
  }
}

/** What our connector says of its own tool in the list: whether it can be used now, and what one use costs at most. */
function listing(tool: ConnectorTool): { readonly available?: unknown; readonly price_usd?: unknown } {
  const own = tool.meta?.[OURS]
  return typeof own === "object" && own !== null ? own : {}
}

const OURS = "rhobear"

export interface ModelLike {
  readonly providerID: string
  readonly id: string
  readonly name: string
  readonly type?: string
}

export interface ModelOffer {
  readonly provider: string
  readonly model: string
  readonly name: string
}

// Not on a key of the person's: the models that run here, and the free ones.
const KEYLESS = new Set(["ollama", "lmstudio", "openrho", "opencode"])

const MODEL_TYPE: Partial<Record<Kind, string>> = { picture: "image", video: "video", speech_to_text: "transcription" }

/** The models `ownModel` looks through: a plain list of models has only those that chat. */
export const MODEL_TYPES = Object.values(MODEL_TYPE)

/** A model on the person's own key that does this kind of work: not ours, and not one running on this computer. */
export function ownModel(kind: Kind, models: readonly ModelLike[]): ModelOffer | undefined {
  const type = MODEL_TYPE[kind]
  if (!type) return
  const model = models.find(
    (item) => item.providerID !== OURS && !KEYLESS.has(item.providerID) && item.type === type,
  )
  return model ? { provider: model.providerID, model: model.id, name: model.name } : undefined
}

export interface Answer {
  readonly computer: Facts
  readonly verdict: Verdict
  readonly ours: Ours
  readonly ownModel?: ModelOffer
}

/** The model-facing summary: the facts, the verdict, and the honest ways on in that order. What credit is left stays out. */
export function sentence(result: Answer): string {
  const facts = result.computer
  const graphics = facts.graphics?.name
    ? `graphics ${facts.graphics.name}${facts.graphics.memoryBytes ? ` with ${gigabytes(facts.graphics.memoryBytes)} GB` : ""}`
    : "graphics not known"
  const lines = [
    `This computer: ${gigabytes(facts.memory.totalBytes)} GB of memory (${gigabytes(facts.memory.freeBytes)} GB free), ${facts.cores} processor cores, ${graphics}${facts.diskFreeBytes ? `, ${gigabytes(facts.diskFreeBytes)} GB free disk` : ""}.`,
    verdictLine(result.verdict),
  ]
  if (result.ownModel) lines.push(`On the person's own key: ${result.ownModel.provider}/${result.ownModel.model}.`)
  const ours = oursLine(result)
  if (ours) lines.push(ours)
  return lines.join("\n")
}

function verdictLine(verdict: Verdict) {
  if (verdict.level === "not_known")
    return "Verdict: not known. Needed: the model file's size, or the memory the program's own page asks for, and for pictures, video and 3D the graphics card's memory."
  if (verdict.level === "well") return "Verdict: runs well."
  const { needsGb, hasGb } = verdictGigabytes(verdict)
  const where = verdict.graphics ? "of graphics memory" : "of memory"
  const has = `this computer has ${hasGb ?? 0} GB`
  const needs = `${needsGb ?? 0} GB ${where}`
  if (verdict.level === "tight") return `Verdict: tight, may be slow. It runs well from about ${needs}; ${has}.`
  return `Verdict: too weak. It needs about ${needs}; ${has}. The person may still try it here.`
}

function oursLine(result: Answer) {
  if (result.ours.state === "signed_out") return "RHOBEAR can do this once the person has signed in."
  if (result.ours.state === "models") return "RHOBEAR runs large models: the person picks one in the model list."
  if (result.ours.state !== "ready") return
  const price =
    result.ours.priceUsd === undefined ? "; the price is not known" : ` for up to ${dollars(result.ours.priceUsd)}`
  return `RHOBEAR can do it with ${result.ours.tool}${price}.`
}
