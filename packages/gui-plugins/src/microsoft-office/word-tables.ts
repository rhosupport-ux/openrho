import type { YrsSession, YrsStorySegment } from "@betteroffice/docx/yrs"
import { Option, Schema } from "effect"
import { narrowedColumns, readingRoom, tableStays } from "./word-width"

/** Each column's width is one edit of the worker's own copy, about a millisecond; past this many, opening would wait. */
const MOST_COLUMNS = 120

const optionalNumber = Schema.optional(Schema.NullOr(Schema.Finite))

const Table = Schema.Struct({
  grid: Schema.Array(Schema.Finite),
  rows: Schema.Array(
    Schema.Struct({
      cells: Schema.Array(
        Schema.Struct({
          story: Schema.String,
          tcPr: Schema.optional(Schema.NullOr(Schema.Struct({ colspan: optionalNumber }))),
        }),
      ),
    }),
  ),
  tblPr: Schema.optional(
    Schema.NullOr(
      Schema.Struct({
        floating: Schema.optional(Schema.Unknown),
        width: optionalNumber,
        widthType: Schema.optional(Schema.NullOr(Schema.String)),
        _originalFormatting: Schema.optional(
          Schema.NullOr(
            Schema.Struct({ indent: Schema.optional(Schema.NullOr(Schema.Struct({ value: Schema.Finite }))) }),
          ),
        ),
      }),
    ),
  ),
})

const decodeTable = Schema.decodeUnknownOption(Table)

/**
 * The tables of a document whose words are laid out for a narrow pane: their columns get narrower with the page, and
 * their own widths back with the document's own pages. The file is never written, only this copy of it.
 */
export function createWordTables(
  session: Pick<YrsSession, "storySegments" | "setColumnWidth">,
  segments: readonly YrsStorySegment[],
) {
  const tables = segments.flatMap((segment) =>
    segment.kind === "embed" && segment.embedKind === "table"
      ? [Option.getOrUndefined(decodeTable(segment.payload))]
      : [],
  )

  // What each table's columns are now.
  const now = tables.map((table) => table?.grid ?? [])

  // Read once, and only for a pane that would narrow them.
  const state = { plain: undefined as boolean | undefined }

  // Only words in the cells: a picture or a table in a cell keeps its size, and a table set beside the words its place.
  const plain = () =>
    (state.plain ??=
      now.flat().length <= MOST_COLUMNS &&
      tables.every(
        (table) =>
          table !== undefined &&
          table.grid.length > 0 &&
          !table.tblPr?.floating &&
          table.rows.every(
            (row) =>
              // Cells past the grid have no column to narrow.
              row.cells.reduce((sum, cell) => sum + (cell.tcPr?.colspan ?? 1), 0) <= table.grid.length &&
              row.cells.every((cell) =>
                session.storySegments(cell.story).every((part) => part.kind !== "embed" || part.embedKind === "tab"),
              ),
          ),
      ))

  const indents = tables.map((table) => Math.max(0, table?.tblPr?._originalFormatting?.indent?.value ?? 0))

  const columns = (width: number) =>
    tables.map((table, index) => narrowedColumns(table?.grid ?? [], readingRoom(width), indents[index]))

  return {
    /** Whether every table still holds its words on a page this wide. */
    fits: (width: number) =>
      tables.length === 0 ||
      (plain() &&
        tables.every((table, index) => tableStays(table?.tblPr ?? {}, indents[index], readingRoom(width))) &&
        columns(width).every((grid) => grid !== undefined)),
    /** Gives every table its columns for a page this wide; undefined gives them the document's own. */
    lay: (width: number | undefined) => {
      const next = width === undefined ? tables.map((table) => table?.grid) : columns(width)

      next.forEach((grid, tableIndex) => {
        grid?.forEach((column, index) => {
          if (now[tableIndex][index] !== column)
            session.setColumnWidth({ story: "body", tableIndex, row: 0, column: index }, column)
        })

        if (grid) now[tableIndex] = grid
      })
    },
  }
}
