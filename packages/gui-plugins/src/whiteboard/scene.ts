/** A piece of a whiteboard file. Only what the app reads is typed; the rest is written back untouched. */
export type SceneElement = Record<string, unknown> & {
  id: string
  type: string
  version?: number
}

/**
 * A whiteboard file, split into the pieces Excalidraw can draw and the short pieces an agent wrote.
 *
 * A short piece is Excalidraw's own skeleton form: it names its words in `label.text` and has no `version`, so it
 * has to be measured and made full by the view, after the fonts it uses have loaded.
 */
export type Scene = {
  readonly elements: readonly SceneElement[]
  readonly short: readonly SceneElement[]
  readonly appState: Record<string, unknown>
  readonly files: Record<string, unknown>
  /** The file's other top-level fields, so writing it back keeps what this reader does not know. */
  readonly rest: Record<string, unknown>
}

const decoder = new TextDecoder()

const encoder = new TextEncoder()

const empty = (): Scene => ({ elements: [], short: [], appState: {}, files: {}, rest: {} })

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** A link may open only on a press, and only where the app can send a person: never a script or a local file. */
function safeLink(value: unknown) {
  if (typeof value !== "string") return null

  const link = value.trim()

  return /^(?:https?:|mailto:)/i.test(link) ? link : null
}

function piece(value: unknown): SceneElement | undefined {
  if (!record(value) || typeof value.id !== "string" || !value.id) return

  if (typeof value.type !== "string" || !value.type) return

  const next: Record<string, unknown> = { ...value }
  next.link = safeLink(value.link)

  // A web page or a video in a file is not drawn by itself, and neither is an AI-made page.
  if (value.type === "embeddable" || value.type === "iframe") {
    next.type = "rectangle"
    // The rectangle keeps its place and size, but nothing about it can load a page.
    next.link = null
  }

  if (value.type === "magicframe") next.type = "frame"

  // A short group says which pieces it holds; without that list the converter has nothing to put in it.
  if (next.type === "frame" && typeof value.version !== "number" && !Array.isArray(next.children)) next.children = []

  return next as SceneElement
}

function read(value: unknown): Scene {
  if (!record(value) || value.type !== "excalidraw" || !Array.isArray(value.elements)) return empty()

  const elements: SceneElement[] = []
  const short: SceneElement[] = []

  for (const raw of value.elements) {
    const item = piece(raw)

    if (!item) continue

    if (typeof item.version === "number") elements.push(item)
    else short.push(item)
  }

  const rest = Object.fromEntries(
    Object.entries(value).filter(([name]) => name !== "elements" && name !== "appState" && name !== "files"),
  )

  return {
    elements,
    short,
    appState: record(value.appState) ? (value.appState as Record<string, unknown>) : {},
    files: record(value.files) ? (value.files as Record<string, unknown>) : {},
    rest,
  }
}

/** Why these bytes are not a whiteboard file, or undefined when they are (or are empty). */
export function problem(bytes: Uint8Array): "format" | undefined {
  const text = decoder.decode(bytes)

  if (!text.trim()) return undefined

  let value: unknown

  try {
    value = JSON.parse(text)
  } catch {
    return "format"
  }

  if (!record(value) || value.type !== "excalidraw" || !Array.isArray(value.elements)) return "format"

  return undefined
}

/** Reads a file. A file that is not one reads as an empty board; ask `problem` first to tell the two apart. */
export function readScene(bytes: Uint8Array): Scene {
  const text = decoder.decode(bytes)

  if (!text.trim()) return empty()

  try {
    return read(JSON.parse(text))
  } catch {
    return empty()
  }
}

/** Writes the file back. Everything this reader did not understand, and every picture, stays as it was. */
export function writeScene(scene: Scene): Uint8Array {
  const data = {
    type: "excalidraw",
    version: 2,
    source: "https://excalidraw.com",
    ...scene.rest,
    // A short piece that was never made full is still the person's drawing, so it is written back rather than lost.
    elements: [...scene.elements, ...scene.short],
    appState: scene.appState,
    files: scene.files,
  }

  return encoder.encode(JSON.stringify(data, null, 2))
}

const letters = (value: unknown) => String(value).replace(/\s+/g, "")

/**
 * Excalidraw keeps a text twice: `originalText` as typed, and `text` as broken into lines. An agent often changes only
 * one. Whichever is new counts; without an older version to compare with, the words a person would have seen count.
 */
export function sameWords(item: SceneElement, before?: SceneElement): SceneElement {
  if (item.type !== "text" || typeof item.text !== "string") return item

  if (typeof item.originalText === "string") {
    if (letters(item.text) === letters(item.originalText)) return item

    if (before && letters(before.originalText) !== letters(item.originalText)) return item
  }

  return { ...item, originalText: item.text }
}

/** A fast key for one finished piece: Excalidraw bumps one of these on every real change, and on nothing else. */
function key(item: SceneElement) {
  if (typeof item.version !== "number") return stable(item)

  return [
    item.id,
    item.type,
    item.version,
    item.versionNonce,
    item.updated,
    item.isDeleted ? 1 : 0,
    item.x,
    item.y,
    item.width,
    item.height,
    item.angle,
  ].join("\u0000")
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`

  if (record(value))
    return `{${Object.keys(value)
      .filter((name) => value[name] !== undefined)
      .sort()
      .map((name) => `${JSON.stringify(name)}:${stable(value[name])}`)
      .join(",")}}`

  return JSON.stringify(value) ?? "null"
}

function sameElements(a: readonly SceneElement[], b: readonly SceneElement[]) {
  return a.length === b.length && a.every((item, index) => key(item) === key(b[index]!))
}

/** A fingerprint of the pieces, for comparing a board on every pointer move without copying it. */
export function sceneKey(elements: readonly SceneElement[]) {
  return elements.map(key).join("|")
}

/** Whether two scenes draw the same pieces. Looking, panning and zooming change no piece, so they are no change. */
export function sameScene(a: Pick<Scene, "elements" | "short">, b: Pick<Scene, "elements" | "short">) {
  return sameElements(a.elements, b.elements) && sameElements(a.short, b.short)
}

function changedSince(item: SceneElement | undefined, base: SceneElement | undefined) {
  if (!item) return true

  if (!base) return true

  return stable(item) !== stable(base)
}

function tombstone(item: SceneElement | undefined, fallback: SceneElement | undefined): SceneElement | undefined {
  const source = item ?? fallback

  if (!source) return

  if (source.isDeleted === true) return source

  return {
    ...source,
    isDeleted: true,
    version: Math.max(Number(source.version) || 0, Number(fallback?.version) || 0) + 1,
    versionNonce: Math.floor(Math.random() * 2 ** 31),
    updated: Date.now(),
  }
}

/**
 * Joins what the person did with what the agent wrote while they worked.
 *
 * The file both started from is `base`. A piece only the person changed keeps their version. A piece both changed
 * takes the newer version, and the person's on a tie. A piece only one of them added stays. A piece the agent took out
 * goes, unless the person changed it, and a piece the person deleted does not come back with the agent's file.
 */
export function merge(input: {
  base: readonly SceneElement[]
  mine: readonly SceneElement[]
  theirs: readonly SceneElement[]
}): SceneElement[] {
  const base = new Map(input.base.map((item) => [item.id, item]))
  const mine = new Map(input.mine.map((item) => [item.id, item]))
  const theirs = new Map(input.theirs.map((item) => [item.id, item]))
  const out: SceneElement[] = []
  const used = new Set<string>()

  const add = (item: SceneElement | undefined) => {
    if (!item || used.has(item.id)) return

    used.add(item.id)
    out.push(item)
  }

  // The person's order is their z-order, so it comes first; the agent's new pieces follow.
  for (const item of input.mine) {
    const other = theirs.get(item.id)
    const original = base.get(item.id)
    const own = changedSince(item, original)
    const agent = other ? changedSince(other, original) : false

    // Both changed the same piece: the newer version wins, and the person's wins a tie. Only the agent changed it: the
    // agent's copy still loses to the person's saved piece when it is older, as a file read before that save is.
    if (own && agent) add(Number(other!.version) > Number(item.version) ? other : item)
    else if (own) add(item)
    else if (other && Number(item.version) > Number(other.version)) add(item)
    else add(other ?? tombstone(item, original))
  }

  for (const item of input.theirs) {
    if (used.has(item.id)) continue

    const original = base.get(item.id)
    const own = mine.get(item.id)

    // A piece the person deleted stays deleted, even though the agent's file still has it.
    if (own && changedSince(own, original)) add(own)
    else add(item)
  }

  // A piece the agent took out, which the person never saw in their own list, still needs its tombstone.
  for (const item of input.base) {
    if (used.has(item.id)) continue

    if (!mine.has(item.id) && !theirs.has(item.id)) add(tombstone(undefined, item))
  }

  return out
}
