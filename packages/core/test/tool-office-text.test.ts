import { expect, test } from "bun:test"
import * as xlsx from "xlsx"
import { SessionTitle } from "@openrho/core/session/title"
import { OfficeText } from "@openrho/core/tool/office-text"

const text = async (file: string, bytes: Uint8Array) => {
  const result = await OfficeText.convert(file, bytes)

  return result.type === "text" ? result.text : `FAILED ${result.reason}`
}

/** A ZIP of the given parts, as Word and PowerPoint write them. */
function zip(parts: Record<string, string>) {
  const container = xlsx.CFB.utils.cfb_new()
  for (const [name, content] of Object.entries(parts))
    xlsx.CFB.utils.cfb_add(container, `/${name}`, Buffer.from(content))

  return new Uint8Array(xlsx.CFB.write(container, { type: "buffer", fileType: "zip" }))
}

function book() {
  const book = xlsx.utils.book_new()
  const sales = xlsx.utils.aoa_to_sheet([
    ["Item", "Price", "Share", "Since"],
    ["Mug", 14, 0.123456, 46204.5],
    ["Bag", 38.5, 0.5, 46205],
  ])
  sales.B2.z = "$#,##0.00"
  sales.C2.z = "0%"
  sales.D2.z = "m/d/yy h:mm"
  sales.D3.z = "m/d/yy"
  sales.B4 = { t: "n", v: 52.5, f: "SUM(B2:B3)" }
  sales["!ref"] = "A1:D4"
  xlsx.utils.book_append_sheet(book, sales, "Sales")
  xlsx.utils.book_append_sheet(book, xlsx.utils.aoa_to_sheet([["Ask Dana\nfirst"]]), "Private")
  xlsx.utils.book_set_sheet_visibility(book, 1, 1)

  return book
}

for (const [name, bookType] of [
  ["Sales.xlsx", "xlsx"],
  ["Sales.xls", "biff8"],
  ["Sales.XLSB", "xlsb"],
] as const)
  test(`${name}: sheet names, addresses, formulas with their values, and hidden sheets`, async () => {
    const read = await text(name, new Uint8Array(xlsx.write(book(), { type: "buffer", bookType })))

    expect(read).toContain('Workbook with 2 sheets: "Sales", "Private" (hidden)')
    expect(read).toContain("A2: Mug | B2: $14.00 | C2: 12% (0.123456) | D2: 2026-07-01 12:00")
    expect(read).toContain("D3: 2026-07-02")
    // The library that writes this test's files puts formulas only into the newest format.
    expect(read).toContain(bookType === "xlsx" ? "B4: 52.5 [=SUM(B2:B3)]" : "B4: 52.5")
    expect(read).toContain('## Sheet "Private" (hidden)\nA1: Ask Dana / first')
  })

test("a Word file: headings, lists, tables, notes and comments, and a text box only once", async () => {
  const p = (words: string, style = "") => `<w:p>${style}<w:r><w:t xml:space="preserve">${words}</w:t></w:r></w:p>`
  const read = await text(
    "Offer.docx",
    zip({
      "word/document.xml": `<w:document><w:body>${p("Offer &amp; terms", '<w:pPr><w:pStyle w:val="Heading2"/></w:pPr>')}${p("Sixty mugs", "<w:pPr><w:numPr/></w:pPr>")}<w:p><w:r><w:t>Due soon</w:t><w:commentReference w:id="4"/></w:r><w:del><w:r><w:delText>gone</w:delText></w:r></w:del></w:p><w:tbl><w:tr><w:tc>${p("Mugs")}</w:tc><w:tc>${p("$612")}${p("net")}</w:tc></w:tr></w:tbl><w:p><w:r><mc:AlternateContent><mc:Choice><w:txbxContent>${p("In a box")}</w:txbxContent></mc:Choice><mc:Fallback><w:txbxContent>${p("In a box")}</w:txbxContent></mc:Fallback></mc:AlternateContent></w:r></w:p></w:body></w:document>`,
      "word/comments.xml": `<w:comments><w:comment w:id="4" w:author="Dana">${p("Which day?")}</w:comment></w:comments>`,
      "word/footer1.xml": `<w:ftr>${p("Page foot")}</w:ftr>`,
    }),
  )

  expect(read).toBe(
    [
      "## Offer & terms",
      "- Sixty mugs",
      "Due soon[comment 4]",
      "| Mugs | $612 / net |",
      "In a box",
      "",
      "## Comments",
      "[comment 4] Dana: Which day?",
      "",
      "## Footer of the page",
      "Page foot",
      "",
    ].join("\n"),
  )
})

test("a PowerPoint file: slides in the order they are shown, with their notes", async () => {
  const slide = (words: string, show = "") => `<p:sld${show}><a:p><a:r><a:t>${words}</a:t></a:r></a:p></p:sld>`
  const link = (id: string, target: string, type = "slide") =>
    `<Relationship Id="${id}" Type="http://x/${type}" Target="${target}"/>`
  const read = await text(
    "Plan.pptx",
    zip({
      "ppt/presentation.xml": `<p:presentation><p:sldIdLst><p:sldId id="1" r:id="r2"/><p:sldId id="2" r:id="r1"/></p:sldIdLst></p:presentation>`,
      "ppt/_rels/presentation.xml.rels": `<Relationships>${link("r1", "slides/slide1.xml")}${link("r2", "slides/slide2.xml")}</Relationships>`,
      "ppt/slides/slide1.xml": slide("Second", ' show="0"'),
      "ppt/slides/slide2.xml": slide("First"),
      "ppt/slides/_rels/slide2.xml.rels": `<Relationships>${link("n", "../notesSlides/notesSlide1.xml", "notesSlide")}</Relationships>`,
      "ppt/notesSlides/notesSlide1.xml": `<p:notes><a:p><a:r><a:t>Ask Dana</a:t></a:r></a:p><a:p><a:fld><a:t>1</a:t></a:fld></a:p></p:notes>`,
    }),
  )

  expect(read).toBe(
    "Presentation with 2 slides\n\n## Slide 1\nFirst\nNotes:\nAsk Dana\n\n## Slide 2 (hidden)\nSecond\n",
  )
})

test("what can not be read says what the person can do", async () => {
  const locked = xlsx.CFB.utils.cfb_new()
  xlsx.CFB.utils.cfb_add(locked, "/EncryptedPackage", Buffer.from("secret"))

  expect(await text("Wages.xlsx", new Uint8Array(xlsx.CFB.write(locked, { type: "buffer" })))).toContain("password")
  expect(await text("Letter.doc", new Uint8Array([0xd0, 0xcf, 0]))).toContain("save it as .docx")
  expect(await text("Broken.docx", new Uint8Array([1, 0, 2]))).toStartWith("FAILED The file is damaged")
})

test("a chat named by the person's own words names a file, not the way to it", () => {
  expect(SessionTitle.opening("Open /home/dana/shop/Sales 2026.xlsx")).toBe("Open Sales 2026.xlsx")
  expect(SessionTitle.opening("Read C:\\Users\\Dana\\Offer.docx please")).toBe("Read Offer.docx please")
  expect(SessionTitle.opening("Look at https://rhobear.ai/buy/plans")).toBe("Look at https://rhobear.ai/buy/plans")
  expect(SessionTitle.opening("either/or and 1/2")).toBe("either/or and 1/2")
})

test("greetings are told from tasks", () => {
  for (const hello of ["hi", "Hi!", "Hello there 👋", "hey rho", "What's up?", "good morning", "Hola", "你好", "test"])
    expect([hello, SessionTitle.isSmallTalk(hello)]).toEqual([hello, true])
  for (const task of ["fix tests", "hi, sort my invoices", "test the login page", "Hello world in Rust", "👍", ""])
    expect([task, SessionTitle.isSmallTalk(task)]).toEqual([task, false])
})
