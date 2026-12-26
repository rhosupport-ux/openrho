import { Option, Schema } from "effect"
import type { ServerApi } from "@/runtime/server/api"

type Tools = ServerApi["experimental"]["rhobear"]["tools"]

export type Press = Parameters<Tools["use"]>[0]

export type ToolName = Press["tool"]

export type Answer = Awaited<ReturnType<Tools["use"]>>

/** What a tool that worked sent back. Its form is each tool's own and is read below, field by field. */
export type Result = Extract<Answer, { ok: true }>["result"]

export type ToolStates = Awaited<ReturnType<Tools["list"]>>

export type Purse = Awaited<ReturnType<Tools["purse"]>>

/** Our tools that have a screen of their own, in the order the page shows them, and what each one runs on. */
export const SCREENS = [
  { id: "imagine", runs: ["image.generate"] },
  { id: "make3d", runs: ["shaperho.make"] },
  { id: "voice", runs: ["voices.sample", "speech.transcribe"] },
  { id: "search", runs: ["web.search"] },
  { id: "vision", runs: ["sight.describe", "sight.read"] },
] as const satisfies readonly { id: string; runs: readonly ToolName[] }[]

/** What stands on this computer and costs nothing: DriveRho, our own program for computer use. */
export const COMPUTER = "computer"

export type RoomID = ScreenID | typeof COMPUTER

export type ScreenID = (typeof SCREENS)[number]["id"]

export const isRoom = (value: string | undefined): value is RoomID =>
  value === COMPUTER || SCREENS.some((screen) => screen.id === value)

/** What one use costs, in dollars: cents as cents, and a part of a cent said as it is, never rounded up or to nothing. */
export function priceWords(price: number) {
  const cents = Math.round(price * 100) / 100

  if (price === 0 || (price >= 0.1 && Math.abs(price - cents) < 1e-9)) return `$${cents.toFixed(2)}`

  return `$${Number(price.toFixed(6))}`
}

/** What a use of a tool has come to. `unsure`: no answer came, so nobody here knows whether it was done. */
export type Run =
  | { at: "idle" }
  | { at: "working"; step?: string }
  | { at: "done"; result: Result }
  | { at: "refused"; code: string; message: string }
  | { at: "unsure" }

/** The cloud's words for an empty purse; every other refusal is shown in its own words. */
const EMPTY = ["allowance_exhausted", "bank_window_limited"]

export const needsCredit = (run: Run) => run.at === "refused" && EMPTY.includes(run.code)

/** Asked again with the same press while the cloud still works on it; it answers by itself when it gives up. */
const AGAIN_MS = 4_000

/** What the cloud says of a press it is already busy with. */
const GOING = ["operation_in_progress", "forge_make_starting"]

/** How many checks in a row may be lost before a make that was under way counts as unanswered. */
const LOST = 30

const rest = (signal: AbortSignal) =>
  new Promise<void>((done) => {
    const timer = setTimeout(done, AGAIN_MS)
    signal.addEventListener("abort", () => {
      clearTimeout(timer)
      done()
    })
  })

/**
 * One press, followed to its end. A long make answers "working" and is asked about with the same press id, which the
 * cloud neither starts nor charges a second time; so once it is known to be under way, a lost check is made again by
 * itself. A first answer that is lost is not: nobody knows then whether it began. Once stopped (another account signed in), nothing more is sent.
 */
export async function follow(input: {
  press: Press
  use: (press: Press) => Promise<Answer>
  signal: AbortSignal
  show: (run: Run) => void
  wait?: (signal: AbortSignal) => Promise<void>
}) {
  input.show({ at: "working" })
  let left = 0

  while (!input.signal.aborted) {
    const answer = await input.use(input.press).catch(() => undefined)

    if (input.signal.aborted) return

    if (!answer) {
      if (left-- <= 0) return input.show({ at: "unsure" })
      await (input.wait ?? rest)(input.signal)
      continue
    }

    const going = answer.ok ? answer.result.status === "working" : GOING.includes(answer.code)

    if (!going) return input.show(answer.ok ? { at: "done", result: answer.result } : { at: "refused", ...answer })
    left = LOST
    input.show({ at: "working", step: answer.ok ? text(answer.result.step) : undefined })
    await (input.wait ?? rest)(input.signal)
  }
}

// One row at a time, so a row in a form we do not know is left out and the others still show.
const each = <A>(rows: Result[string], read: (row: Result[string]) => Option.Option<A>): A[] =>
  Array.isArray(rows) ? rows.flatMap((row) => Option.toArray(read(row))) : []

/** Only a web address is opened or shown, whatever an answer carries. */
const web = (url: string | undefined) =>
  url && URL.canParse(url) && new URL(url).protocol === "https:" ? url : undefined

const readPicture = Schema.decodeUnknownOption(
  Schema.Struct({
    id: Schema.String,
    url: Schema.String,
    width: Schema.optional(Schema.Finite),
    height: Schema.optional(Schema.Finite),
  }),
)

export type MadePicture = { id: string; url: string; width: number; height: number }

export const picturesOf = (result: Result): MadePicture[] =>
  each(result.images, readPicture).flatMap((row) => {
    const url = web(row.url)

    return url ? [{ id: row.id, url, width: row.width || 1024, height: row.height || 1024 }] : []
  })

const readHit = Schema.decodeUnknownOption(
  Schema.Struct({
    title: Schema.optional(Schema.String),
    url: Schema.String,
    description: Schema.optional(Schema.String),
  }),
)

export type Hit = { title: string; url: string; about: string; host: string }

/** What a search found. Its pages are strangers', so a link that is not a plain web address is left out. */
export const hitsOf = (result: Result): Hit[] =>
  each(result.results, readHit).flatMap((row) => {
    if (!URL.canParse(row.url)) return []
    const { protocol, host } = new URL(row.url)

    if (protocol !== "https:" && protocol !== "http:") return []

    return [{ title: row.title || row.url, url: row.url, about: row.description ?? "", host }]
  })

const readModel = Schema.decodeUnknownOption(
  Schema.Struct({
    glb: Schema.optional(Schema.String),
    stl: Schema.optional(Schema.String),
    "3mf": Schema.optional(Schema.String),
    textured_glb: Schema.optional(Schema.String),
    preview: Schema.optional(Schema.String),
  }),
)

export type MadeModel = { preview?: string; files: { kind: "STL" | "3MF" | "GLB" | "color"; url: string }[] }

export function modelOf(result: Result): MadeModel {
  const model = Option.getOrUndefined(readModel(result.model))

  const files = [
    { kind: "STL" as const, url: web(model?.stl) },
    { kind: "3MF" as const, url: web(model?.["3mf"]) },
    { kind: "GLB" as const, url: web(model?.glb) },
    { kind: "color" as const, url: web(model?.textured_glb) },
  ]

  return {
    preview: web(model?.preview),
    files: files.flatMap((file) => (file.url ? [{ ...file, url: file.url }] : [])),
  }
}

const readVoice = Schema.decodeUnknownOption(
  Schema.Struct({
    id: Schema.String,
    name: Schema.optional(Schema.String),
    speakable: Schema.Literal(true),
    notice: Schema.optional(Schema.String),
  }),
)

/** A voice that can read new words now. `notice` says who else gets the words typed for it. */
export type Voice = { id: string; name: string; notice?: string }

export const voicesOf = (result: Result): Voice[] =>
  each(result.voices, readVoice).map((row) => ({ id: row.id, name: row.name || row.id, notice: row.notice }))

const readText = Schema.decodeUnknownOption(Schema.String)

const text = (value: Result[string]) => Option.getOrUndefined(readText(value))

export const soundOf = (result: Result) => web(text(result.url))

export const wordsOf = (result: Result) => text(result.text) ?? text(result.description) ?? ""

/** What the press really cost, in dollars; nothing when it was free or the answer does not say. */
export const chargedOf = (result: Result) => {
  const paid = Option.getOrUndefined(Schema.decodeUnknownOption(Schema.Finite)(result.charged_usd))

  return paid !== undefined && paid > 0 ? paid : undefined
}

/** A word of what was asked, to put it back in its box. */
export const askedWord = (input: Press["input"] | undefined, name: string) => text(input?.[name]) ?? ""

/** Whether credit alone is less than the most one use can cost. It never stops a press: a plan of ours may pay first. */
export const tooLittle = (purse: Purse | undefined, price: number | undefined) =>
  purse?.kind === "credit" &&
  purse.planFirst !== true &&
  purse.unit === "dollars" &&
  purse.left !== undefined &&
  price !== undefined &&
  purse.left < price

/** The most words the cloud reads aloud in one press. */
export const SPEAK_MAX = 200

/** What the cloud takes: a picture of 20 MB and a recording of 34 MB, kept a little under for the way there. */
export const PICTURE_MAX = 20_000_000

export const SOUND_MAX = 30_000_000
