import { describe, expect, test } from "bun:test"
import { fitsStill, narrowedColumns, narrowestLine, readingProperties, readingWidth } from "./word-width"

const letter = [{ properties: { pageWidth: 12_240 } }]

describe("the width a Word document's words are laid out for", () => {
  test("a narrow pane gets a page of its own width", () => {
    expect(readingWidth(450, letter)).toBe(450)
    expect(readingWidth(450, [{ properties: {} }])).toBe(450)
  })

  test("a pane the page is readable in keeps the document's own page", () => {
    expect(readingWidth(612, letter)).toBeUndefined()
    expect(readingWidth(1_100, letter)).toBeUndefined()
  })

  test("a pane nobody measured, and a page of columns, keep the document's own page", () => {
    expect(readingWidth(undefined, letter)).toBeUndefined()
    expect(readingWidth(0, letter)).toBeUndefined()
    expect(readingWidth(450, [...letter, { properties: { pageWidth: 12_240, columnCount: 2 } }])).toBeUndefined()
  })

  test("a very narrow pane never gets a page of a few words a line", () => {
    expect(readingWidth(120, letter)).toBe(280)
  })

  test("a paragraph set far in, or a tab stop past the edge, keeps the document's own page", () => {
    const line = (text: string, properties: Record<string, unknown> = {}) => narrowestLine(text, properties, 720)
    const width = (needed: number) => readingWidth(450, letter, needed)

    // A letter's closing at 4.25 inches, and a quotation two inches in on both sides.
    expect(width(line("Sincerely yours", { indentLeft: 6_120 }))).toBeUndefined()
    expect(width(line("Quoted", { indentLeft: 2_880, indentRight: 2_880 }))).toBeUndefined()
    // A date at the right edge of a letter page, and a closing pushed over with nine tabs.
    expect(width(line("Engineer\t2024", { tabs: [{ alignment: "right", position: 9_360 }] }))).toBeUndefined()
    expect(width(line("\t\t\t\t\t\t\t\t\tSigned"))).toBeUndefined()

    // Plain words, a list, a first line set in, and a tab stop nobody uses.
    expect(width(line("The rent is due on the first day."))).toBe(450)
    expect(width(line("A point", { indentLeft: 1_440, indentFirstLine: -360 }))).toBe(450)
    expect(width(line("A paragraph", { indentFirstLine: 720 }))).toBe(450)
    expect(width(line("No tab", { tabs: [{ alignment: "right", position: 9_360 }] }))).toBe(450)
  })

  test("a table's columns share a narrow page, and one that is narrow already keeps its width", () => {
    // Three columns of a letter page, on 402 px between the margins.
    expect(narrowedColumns([3_120, 3_120, 3_120], 402)).toEqual([2_010, 2_010, 2_010])
    // "No." stays as it is, and a date stops where it still reads.
    expect(narrowedColumns([600, 4_380, 4_380], 402)).toEqual([600, 2_715, 2_715])
    expect(narrowedColumns([1_000, 4_180, 4_180], 402)).toEqual([900, 2_565, 2_565])
    expect(narrowedColumns([1_500, 1_500], 402)).toEqual([1_500, 1_500])
    // Nine columns would hold a syllable each: the document keeps its own pages.
    expect(
      narrowedColumns(
        Array.from({ length: 9 }, () => 1_040),
        402,
      ),
    ).toBeUndefined()
    expect(
      narrowedColumns(
        Array.from({ length: 12 }, () => 800),
        402,
      ),
    ).toBeUndefined()
  })

  test("a small resize keeps the pages, a large one lays them out again", () => {
    expect(fitsStill(450, 500)).toBe(true)
    expect(fitsStill(450, 590)).toBe(false)
    expect(fitsStill(450, undefined)).toBe(false)
    expect(fitsStill(undefined, 450)).toBe(false)
    expect(fitsStill(undefined, undefined)).toBe(true)
  })

  test("the page keeps what the document says about anything but its width, margins, header and footer", () => {
    expect(readingProperties({ pageHeight: 15_840, marginLeft: 1_440, bidi: true }, 400)).toMatchObject({
      pageHeight: 15_840,
      bidi: true,
      pageWidth: 6_000,
      marginLeft: 360,
      headerReferences: [],
    })
  })
})
