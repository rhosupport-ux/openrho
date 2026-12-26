/** Below this scale a page's letters are too small to read at once: 11 pt words come out under 11 px. */
const READABLE_SCALE = 0.75

/** The narrowest page words are laid out for, in CSS pixels. */
const NARROWEST = 280

/** Twips in one CSS pixel. */
const TWIPS = 15

/** The margins of a page laid out for reading, in CSS pixels. */
const SIDE = 24
const END = 36

/** The shortest line that still reads as words, in CSS pixels. */
const LINE = 200

/** The narrowest a table's column is made, in CSS pixels: a word or two a line. */
const COLUMN = 60

type Section = { readonly properties: { readonly pageWidth?: number; readonly columnCount?: number } }

/** Letter paper, which a document that names no size gets. */
const LETTER = 12_240

const twips = (value: unknown) => (typeof value === "number" ? Math.max(0, value) : 0)

/**
 * How wide the space between the margins must be for this paragraph, in CSS pixels: what its indents and its tabs take
 * away, and a readable line. `properties` are the paragraph's as the engine gives them, its styles included.
 */
export function narrowestLine(text: string, properties: Readonly<Record<string, unknown>>, defaultTab: number) {
  const indents = twips(properties.indentLeft) + twips(properties.indentRight) + twips(properties.indentFirstLine)
  const run = Math.max(0, ...(text.match(/\t+/g) ?? []).map((tabs) => tabs.length))
  const stops =
    run > 0 && Array.isArray(properties.tabs)
      ? properties.tabs.map((stop: { readonly position?: unknown }) => twips(stop.position))
      : []

  return Math.max((indents + run * defaultTab) / TWIPS + LINE, ...stops.map((stop) => stop / TWIPS))
}

/**
 * How wide to lay out the words for a pane `pane` pixels wide; undefined keeps the document's own pages, as when a
 * paragraph needs more than `needed` pixels between the margins.
 */
export function readingWidth(pane: number | undefined, sections: readonly Section[], needed = 0) {
  if (!pane) return undefined
  // Columns narrower than the page they were set for would hold a word or two a line.
  if (sections.some((section) => (section.properties.columnCount ?? 1) > 1)) return undefined

  const page = Math.max(...sections.map((section) => section.properties.pageWidth ?? LETTER)) / TWIPS

  if (pane / page >= READABLE_SCALE) return undefined

  const width = Math.max(NARROWEST, Math.round(pane))

  return width - 2 * SIDE >= needed ? width : undefined
}

/** The space between the margins of a page laid out for reading, in CSS pixels. */
export const readingRoom = (width: number) => width - 2 * SIDE

/**
 * Whether a table stays on a page with `room` CSS pixels between the margins. The engine stretches its columns to the
 * width the file gives the table itself, whatever they are made; past the margin it is still on the page.
 */
export function tableStays(
  table: { readonly width?: number | null; readonly widthType?: string | null },
  indent: number,
  room: number,
) {
  const width = table.width ?? 0
  // Fiftieths of a percent of the room.
  const share = table.widthType === "pct" ? (width / 5_000) * room * TWIPS : 0
  const own = table.widthType === "dxa" ? width : share

  return indent + own <= (room + SIDE) * TWIPS
}

/**
 * A table's columns, in twips, on a page with `room` CSS pixels between the margins, set in by `indent` twips. None is made narrower than holds a
 * word or two; the others share what is left as they did. Undefined when the page has no room for all of them.
 */
export function narrowedColumns(grid: readonly number[], room: number, indent = 0) {
  const space = room * TWIPS - indent

  if (total(grid) <= space) return grid
  const least = grid.map((column) => Math.min(column, COLUMN * TWIPS))

  return total(least) <= space ? shareColumns(grid, least, space, new Set()) : undefined
}

// `held` are the columns that already stand at their least width; holding one leaves less for the others.
function shareColumns(grid: readonly number[], least: readonly number[], space: number, held: Set<number>): number[] {
  const left = space - total(least.filter((_, index) => held.has(index)))
  const share = left / total(grid.filter((_, index) => !held.has(index)))
  const short = grid.flatMap((column, index) => (!held.has(index) && column * share < least[index] ? [index] : []))

  if (short.length > 0) return shareColumns(grid, least, space, new Set([...held, ...short]))

  return grid.map((column, index) => (held.has(index) ? least[index] : Math.floor(column * share)))
}

const total = (columns: readonly number[]) => columns.reduce((sum, column) => sum + column, 0)

/** Whether pages laid out `laid` wide still read well where `wanted` would be chosen now. */
export function fitsStill(laid: number | undefined, wanted: number | undefined) {
  if (laid === undefined || wanted === undefined) return laid === wanted

  return Math.abs(wanted / laid - 1) <= 0.2
}

/** A section's properties on a page `width` pixels wide: small margins, and no header or footer between the words. */
export function readingProperties<T extends object>(properties: T, width: number) {
  return {
    ...properties,
    pageWidth: width * TWIPS,
    marginLeft: SIDE * TWIPS,
    marginRight: SIDE * TWIPS,
    marginTop: END * TWIPS,
    marginBottom: END * TWIPS,
    gutter: 0,
    headerReferences: [],
    footerReferences: [],
  }
}
