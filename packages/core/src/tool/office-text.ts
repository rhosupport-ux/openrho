export * as OfficeText from "./office-text.js"

import path from "path"
import { Parser } from "htmlparser2"
import { createHash } from "node:crypto"
import type { CellObject, WorkBook, WorkSheet } from "xlsx"

/**
 * Excel, Word and PowerPoint files as text, so a model reads them on a computer that has no Office, Python or
 * anything else that opens them, and nobody has to unpack a file into the person's folder to look inside.
 */

const SHEETS = new Set([".xlsx", ".xlsm", ".xltx", ".xltm", ".xlsb", ".xls", ".xlt", ".ods"])
const WORD = new Set([".docx", ".docm", ".dotx", ".dotm"])
const SLIDES = new Set([".pptx", ".pptm", ".ppsx", ".ppsm", ".potx", ".potm"])
const OLD = new Map([
  [".doc", ".docx"],
  [".ppt", ".pptx"],
])

// Each of these is a ZIP. What it says it unpacks to is checked first, so a small file can not fill the memory.
const MAX_UNPACKED_BYTES = 300 * 1024 * 1024

export type Result =
  | { readonly type: "text"; readonly text: string }
  /** Why the file can not be read, in words for the model to act on. */
  | { readonly type: "failed"; readonly reason: string }

export const handles = (file: string) => {
  const extension = path.extname(file).toLowerCase()

  return SHEETS.has(extension) || WORD.has(extension) || SLIDES.has(extension) || OLD.has(extension)
}

let last: { readonly key: string; readonly result: Result } | undefined

/** The last file is kept, since a long one is read page by page. */
export const convert = async (file: string, bytes: Uint8Array): Promise<Result> => {
  const key = `${path.extname(file).toLowerCase()}:${createHash("sha256").update(bytes).digest("hex")}`

  if (last?.key === key) return last.result
  const result = await read(file, bytes).catch(
    (error: unknown): Result => ({
      type: "failed",
      reason: `The file is damaged or not what its name says (${error instanceof Error ? error.message : String(error)}).`,
    }),
  )
  last = { key, result }

  return result
}

async function read(file: string, bytes: Uint8Array): Promise<Result> {
  const extension = path.extname(file).toLowerCase()
  const newer = OLD.get(extension)

  if (newer)
    return {
      type: "failed",
      reason: `${extension} is the format from before 2007, which can not be read here. Ask the person to save it as ${newer}.`,
    }

  const zipped = bytes[0] === 0x50 && bytes[1] === 0x4b

  if (zipped && unpackedSize(bytes) > MAX_UNPACKED_BYTES)
    return { type: "failed", reason: `It unpacks to more than ${MAX_UNPACKED_BYTES / 1024 / 1024} MB.` }

  // Loaded only when somebody reads such a file.
  const xlsx = await import("xlsx")
  const { CFB } = xlsx

  if (!zipped && bytes[0] === 0xd0 && bytes[1] === 0xcf) {
    const container = CFB.read(Buffer.from(bytes), { type: "buffer" })

    if (container.FullPaths.some((name: string) => name.endsWith("/EncryptedPackage")))
      return { type: "failed", reason: "It is locked with a password. Ask the person to save a copy without one." }
  }

  if (SHEETS.has(extension)) {
    // Old .xls files hold their words in the code page of the Windows they were written on.
    if (!zipped) xlsx.set_cptable(await import("xlsx/dist/cpexcel.full.mjs"))
    const book = xlsx.read(bytes, { type: "array", dense: true, cellFormula: true, cellNF: true, cellHTML: false })

    return { type: "text", text: bookText(book, xlsx) }
  }

  if (!zipped) return { type: "failed", reason: "The file is damaged or not what its name says." }
  const parts = CFB.read(Buffer.from(bytes), { type: "buffer" })

  return { type: "text", text: WORD.has(extension) ? wordText(parts) : slidesText(parts) }
}

// Sums the unpacked sizes the ZIP's own directory names.
function unpackedSize(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  let end = bytes.length - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--

  if (end < 0) return 0
  let at = view.getUint32(end + 16, true)
  let total = 0
  while (at + 46 <= bytes.length && view.getUint32(at, true) === 0x02014b50) {
    total += view.getUint32(at + 24, true)
    at += 46 + view.getUint16(at + 28, true) + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }

  return total
}

type Sheets = typeof import("xlsx")

function bookText(book: WorkBook, xlsx: Sheets) {
  const hidden = (index: number) => (book.Workbook?.Sheets?.[index]?.Hidden ?? 0) > 0
  const names = (book.Workbook?.Names ?? []).filter((item) => !item.Name.startsWith("_xlnm"))

  return [
    `Workbook with ${book.SheetNames.length} ${book.SheetNames.length === 1 ? "sheet" : "sheets"}: ${book.SheetNames.map((name, index) => `"${name}"${hidden(index) ? " (hidden)" : ""}`).join(", ")}`,
    `Each cell is written as address: value. A formula stands behind its value as [=formula].`,
    ...(names.length > 0 ? [`Named ranges: ${names.map((item) => `${item.Name} = ${item.Ref}`).join(", ")}`] : []),
    ...book.SheetNames.flatMap((name, index) => [
      "",
      `## Sheet "${name}"${hidden(index) ? " (hidden)" : ""}`,
      ...sheetLines(book.Sheets[name], xlsx),
    ]),
    "",
  ].join("\n")
}

function sheetLines(sheet: WorkSheet | undefined, xlsx: Sheets) {
  const rows: (CellObject | undefined)[][] = sheet?.["!data"] ?? []
  const lines: string[] = []
  // forEach steps over the holes, so a sheet with one cell far down costs one step.
  rows.forEach((row, r) => {
    const cells: string[] = []
    row?.forEach((cell, c) => {
      const text = cell && cellText(cell, xlsx)

      if (text) cells.push(`${xlsx.utils.encode_cell({ r, c })}: ${text}`)
    })

    if (cells.length > 0) lines.push(cells.join(" | "))
  })
  const merged = sheet?.["!merges"] ?? []

  if (merged.length > 0) lines.push(`Merged cells: ${merged.map((range) => xlsx.utils.encode_range(range)).join(", ")}`)

  return lines.length > 0 ? lines : ["(empty)"]
}

function cellText(cell: CellObject, xlsx: Sheets) {
  const note = (cell.c ?? []).map((item) => item.t?.trim()).filter(Boolean)

  return [
    cellValue(cell, xlsx),
    ...(cell.f ? [`[=${cell.f}]`] : []),
    ...(note.length > 0 ? [`(note: ${flat(note.join(" / "))})`] : []),
  ]
    .filter(Boolean)
    .join(" ")
}

function cellValue(cell: CellObject, xlsx: Sheets) {
  if (cell.v === undefined || cell.v === null) return ""

  if (cell.t === "e") return cell.w ?? "#ERROR"

  if (cell.t !== "n" || typeof cell.v !== "number") return flat(String(cell.v))
  const format = typeof cell.z === "string" ? cell.z : undefined

  // A date is a number of days in the file; its format may put the day or the month first, so it is written plainly.
  if (format && xlsx.SSF.is_date(format)) return dateText(cell.v, xlsx) ?? flat(cell.w ?? String(cell.v))
  const shown = cell.w?.trim()

  if (!shown) return String(cell.v)
  // "$1,200.00" says all there is; 12% and a rounded 3.14 do not, so the exact number stands behind them.
  const exact = !shown.includes("%") && Number(shown.replace(/[^\d.eE+-]/g, "")) === cell.v

  return exact ? flat(shown) : `${flat(shown)} (${cell.v})`
}

function dateText(value: number, xlsx: Sheets) {
  const date = xlsx.SSF.parse_date_code(value)

  if (!date) return undefined
  const two = (part: number) => String(part).padStart(2, "0")
  const time = `${two(date.H)}:${two(date.M)}${date.S ? `:${two(Math.floor(date.S))}` : ""}`

  if (value < 1) return time
  const day = `${date.y}-${two(date.m)}-${two(date.d)}`

  return value % 1 === 0 ? day : `${day} ${time}`
}

const flat = (text: string) => text.replace(/\s*\r?\n\s*/g, " / ")

const part = (parts: Parts, name: string) => {
  const at = parts.FullPaths.findIndex((full) => full.replace(/^[^/]*\//, "") === name)
  const content = parts.FileIndex[at]?.content

  return content ? new TextDecoder().decode(Uint8Array.from(content)) : undefined
}

const partNames = (parts: Parts, pattern: RegExp) =>
  parts.FullPaths.map((full) => full.replace(/^[^/]*\//, ""))
    .filter((name) => pattern.test(name))
    .sort((a, b) => a.localeCompare(b, "en", { numeric: true }))

/** What the library makes of a ZIP: names, and beside each its bytes. */
type Parts = { readonly FullPaths: string[]; readonly FileIndex: { readonly content?: ArrayLike<number> }[] }

type Attributes = Record<string, string>

function walk(
  xml: string,
  on: {
    open: (name: string, attributes: Attributes) => void
    close: (name: string) => void
    text: (text: string) => void
  },
) {
  const parser = new Parser(
    { onopentag: on.open, onclosetag: (name) => on.close(name), ontext: on.text },
    { xmlMode: true, decodeEntities: true },
  )
  parser.write(xml)
  parser.end()
}

/** The paragraphs and tables of a Word or PowerPoint part. The two differ only in the letter before the tag's name. */
function paragraphs(xml: string, letter: "w" | "a") {
  const lines: string[] = []
  // A text box stands inside a paragraph and a table inside a cell, so what is being written is a stack.
  const open: { text: string; before: string }[] = []
  const tables: { cells: string[]; cell: string[] }[] = []
  let reading = false
  let skipped = 0

  const put = (text: string) => {
    const current = open.at(-1)

    if (current) current.text += text
  }
  const line = (text: string) => {
    const cell = tables.at(-1)?.cell

    if (cell) cell.push(text)
    else lines.push(text)
  }

  walk(xml, {
    open(name, attributes) {
      // The same content once more, for programs older than the first copy needs.
      if (name === "mc:Fallback") skipped++

      if (skipped > 0) return

      if (name === `${letter}:p`) open.push({ text: "", before: "" })
      if (name === `${letter}:t`) reading = true
      if (name === `${letter}:tab` && open.at(-1)?.text) put("\t")
      if (name === `${letter}:br` || name === `${letter}:cr`) put(" / ")
      if (name === "w:pStyle") {
        const level = /^(?:heading|berschrift|überschrift|titre|t[ií]tulo|titolo|kop)\s*([1-6])$/i.exec(
          attributes["w:val"] ?? "",
        )?.[1]
        const current = open.at(-1)

        if (current && (level || attributes["w:val"] === "Title")) current.before = `${"#".repeat(Number(level ?? 1))} `
      }
      if (name === "w:numPr") {
        const current = open.at(-1)

        if (current && !current.before) current.before = "- "
      }
      if (name === "w:footnoteReference") put(`[footnote ${attributes["w:id"]}]`)
      if (name === "w:endnoteReference") put(`[endnote ${attributes["w:id"]}]`)
      if (name === "w:commentReference") put(`[comment ${attributes["w:id"]}]`)
      if (name === "wp:docPr") put(`[picture${attributes.descr ? `: ${flat(attributes.descr)}` : ""}]`)
      if (name === `${letter}:tbl`) tables.push({ cells: [], cell: [] })
      if (name === `${letter}:tr`) tables.at(-1)!.cells = []
      if (name === `${letter}:tc`) tables.at(-1)!.cell = []
    },
    close(name) {
      if (name === "mc:Fallback") {
        skipped--

        return
      }

      if (skipped > 0) return

      if (name === `${letter}:t`) reading = false
      if (name === `${letter}:p`) {
        const done = open.pop()

        if (done?.text.trim()) line(done.before + done.text.trimEnd())
      }
      if (name === `${letter}:tc`) tables.at(-1)!.cells.push(tables.at(-1)!.cell.join(" / "))
      if (name === `${letter}:tr`) {
        const table = tables.at(-1)!
        const row = `| ${table.cells.join(" | ")} |`
        const outer = tables.at(-2)

        if (outer) outer.cell.push(row)
        else lines.push(row)
      }
      if (name === `${letter}:tbl`) tables.pop()
    },
    text(text) {
      if (reading && skipped === 0) put(text)
    },
  })

  return lines
}

function wordText(parts: Parts) {
  const body = part(parts, "word/document.xml")

  if (body === undefined) throw new Error("no document inside")
  // Each note and comment is an element with a number, which the text above points at.
  const numbered = (file: string, element: string, label: string) => {
    const xml = part(parts, `word/${file}.xml`)

    if (!xml) return []
    return [...xml.matchAll(new RegExp(`<w:${element}\\b([^>]*)>([\\s\\S]*?)</w:${element}>`, "g"))].flatMap(
      (match) => {
        const id = /w:id="([^"]*)"/.exec(match[1])?.[1]
        const author = /w:author="([^"]*)"/.exec(match[1])?.[1]
        const text = paragraphs(match[2], "w").join(" / ")

        return text ? [`[${label} ${id}]${author ? ` ${author}:` : ""} ${text}`] : []
      },
    )
  }
  const around = (kind: "header" | "footer") => [
    ...new Set(
      partNames(parts, new RegExp(`^word/${kind}\\d*\\.xml$`)).flatMap((name) =>
        paragraphs(part(parts, name) ?? "", "w"),
      ),
    ),
  ]
  const section = (title: string, lines: string[]) => (lines.length > 0 ? ["", `## ${title}`, ...lines] : [])

  return [
    ...paragraphs(body, "w"),
    ...section("Footnotes", numbered("footnotes", "footnote", "footnote")),
    ...section("Endnotes", numbered("endnotes", "endnote", "endnote")),
    ...section("Comments", numbered("comments", "comment", "comment")),
    ...section("Header of the page", around("header")),
    ...section("Footer of the page", around("footer")),
    "",
  ].join("\n")
}

function slidesText(parts: Parts) {
  const targets = (name: string) => {
    const found = new Map<string, { readonly type: string; readonly target: string }>()
    const folder = path.posix.dirname(name)
    walk(part(parts, `${folder}/_rels/${path.posix.basename(name)}.rels`) ?? "", {
      open(tag, attributes) {
        if (tag === "Relationship" && attributes.Id && attributes.Target)
          found.set(attributes.Id, {
            type: attributes.Type ?? "",
            target: attributes.Target.startsWith("/")
              ? attributes.Target.slice(1)
              : path.posix.join(folder, attributes.Target),
          })
      },
      close() {},
      text() {},
    })

    return found
  }
  const show = part(parts, "ppt/presentation.xml")

  if (show === undefined) throw new Error("no slides inside")
  const links = targets("ppt/presentation.xml")
  const order: string[] = []
  walk(show, {
    open(tag, attributes) {
      const target = tag === "p:sldId" ? links.get(attributes["r:id"] ?? "")?.target : undefined

      if (target) order.push(target)
    },
    close() {},
    text() {},
  })

  return [
    `Presentation with ${order.length} ${order.length === 1 ? "slide" : "slides"}`,
    ...order.flatMap((name, index) => {
      const xml = part(parts, name) ?? ""
      const notes = [...targets(name).values()].find((link) => link.type.endsWith("/notesSlide"))
      // The notes page repeats the slide's number in a field of its own.
      const spoken = notes
        ? paragraphs((part(parts, notes.target) ?? "").replace(/<a:fld\b[\s\S]*?<\/a:fld>/g, ""), "a")
        : []

      return [
        "",
        `## Slide ${index + 1}${/<p:sld\b[^>]*\bshow="(?:0|false)"/.test(xml) ? " (hidden)" : ""}`,
        ...paragraphs(xml, "a"),
        ...(spoken.length > 0 ? ["Notes:", ...spoken] : []),
      ]
    }),
    "",
  ].join("\n")
}
