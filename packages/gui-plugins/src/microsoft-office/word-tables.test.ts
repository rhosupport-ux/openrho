import { expect, test } from "bun:test"
import type { YrsStorySegment } from "@betteroffice/docx/yrs"
import { createWordTables } from "./word-tables"

type Part = NonNullable<unknown>

const table = (
  grid: readonly number[],
  more: { readonly rows?: Part; readonly tblPr?: Part; readonly grid?: Part } = {},
): YrsStorySegment => ({
  kind: "embed",
  embedKind: "table",
  payload: { grid, rows: [{ cells: grid.map((_, index) => ({ story: `cell${index}` })) }], ...more },
  attributes: {},
})

const words: YrsStorySegment = { kind: "text", text: "Rent", attributes: {} }
const picture: YrsStorySegment = { kind: "embed", embedKind: "image", payload: {}, attributes: {} }

const setup = (segments: readonly YrsStorySegment[], cell: YrsStorySegment = words) => {
  const edits: string[] = []

  const tables = createWordTables(
    {
      storySegments: () => [cell],
      // SAFETY: the receipt is never read.
      // oxlint-disable-next-line anti-slop/no-chained-type-assertions -- see SAFETY above
      setColumnWidth: (at, width) => edits.push(`${at.tableIndex}.${at.column}=${width}`) as unknown as never,
    },
    segments,
  )

  return { tables, edits }
}

test("a table's columns narrow with the page and get their own widths back", () => {
  const { tables, edits } = setup([words, table([3_120, 3_120, 3_120]), words, table([1_500])])

  expect(tables.fits(450)).toBe(true)
  tables.lay(450)
  expect(edits.splice(0)).toEqual(["0.0=2010", "0.1=2010", "0.2=2010"])

  tables.lay(450)
  expect(edits).toEqual([])

  tables.lay(undefined)
  expect(edits).toEqual(["0.0=3120", "0.1=3120", "0.2=3120"])
})

test("a document keeps its own pages for a table that cannot be narrowed", () => {
  expect(setup([words]).tables.fits(450)).toBe(true)
  expect(setup([table([3_120, 3_120])], picture).tables.fits(450)).toBe(false)
  expect(setup([table([3_120, 3_120], { tblPr: { floating: {} } })]).tables.fits(450)).toBe(false)
  expect(setup([table(Array.from({ length: 9 }, () => 1_040))]).tables.fits(450)).toBe(false)
  expect(setup([table([], { grid: undefined })]).tables.fits(450)).toBe(false)
})

test("a table the engine would set wider than the narrow page keeps the document's own pages", () => {
  const three = [3_120, 3_120, 3_120]
  const fits = (tblPr: Part, grid: readonly number[] = three) => setup([table(grid, { tblPr })]).tables.fits(450)

  const indent = (value: number) => ({ _originalFormatting: { indent: { type: "dxa", value } } })

  // The engine stretches the columns back to the width the file gives the table itself.
  expect(fits({ width: 9_360, widthType: "dxa" })).toBe(false)
  expect(fits({ width: 7_000, widthType: "pct" })).toBe(false)
  expect(fits({ width: 5_400, widthType: "dxa", ...indent(1_440) }, [1_800, 1_800, 1_800])).toBe(false)

  expect(fits({ width: 6_000, widthType: "dxa" }, [2_000, 2_000, 2_000])).toBe(true)
  expect(fits({ width: 5_000, widthType: "pct" })).toBe(true)
  expect(fits({ width: 0, widthType: "auto" })).toBe(true)
  expect(fits({ width: null, widthType: null, _originalFormatting: null })).toBe(true)
})

test("a table set in from the edge shares what is left of the page", () => {
  const { tables, edits } = setup([
    table([3_120, 3_120, 3_120], {
      tblPr: { width: 0, widthType: "auto", _originalFormatting: { indent: { type: "dxa", value: 720 } } },
    }),
  ])

  expect(tables.fits(450)).toBe(true)
  tables.lay(450)
  expect(edits).toEqual(["0.0=1770", "0.1=1770", "0.2=1770"])
})

test("a row with more cells than the table has columns keeps the document's own pages", () => {
  const rows = (cells: readonly Part[]) => ({ rows: [{ cells }] })

  expect(setup([table([4_000], rows([{ story: "a" }, { story: "b" }]))]).tables.fits(450)).toBe(false)
  expect(setup([table([4_000, 4_000], rows([{ story: "a", tcPr: { colspan: 2 } }]))]).tables.fits(450)).toBe(true)
  expect(
    setup([table([4_000, 4_000], rows([{ story: "a", tcPr: { colspan: 2 } }, { story: "b" }]))]).tables.fits(450),
  ).toBe(false)
})
