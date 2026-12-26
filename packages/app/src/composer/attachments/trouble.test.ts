import { expect, test } from "bun:test"
import { deflateRawSync } from "node:zlib"
import { fileTrouble } from "./trouble"

/** A ZIP with one packed sheet, as far as it is read. */
const book = (cells: string) => {
  const name = Buffer.from("xl/worksheets/sheet1.xml")
  const part = deflateRawSync(`<worksheet><sheetData>${cells}</sheetData></worksheet>`)
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(name.length, 26)
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0)
  central.writeUInt16LE(8, 10)
  central.writeUInt32LE(part.length, 20)
  central.writeUInt16LE(name.length, 28)

  return new Uint8Array(Buffer.concat([local, name, part, central, name]))
}

test("an empty table and an empty file are named, a filled one is not", async () => {
  expect(await fileTrouble(new File([book("")], "stock.xlsx"))).toBe("empty")
  expect(await fileTrouble(new File([book('<row r="1"><c r="A1"><v>3</v></c></row>')], "stock.xlsx"))).toBeUndefined()
  expect(await fileTrouble(new File([], "notes.txt"))).toBe("empty")
  expect(await fileTrouble(new File(["hello"], "notes.txt"))).toBeUndefined()
})

test("a password on an Office file is named", async () => {
  const letters = [..."EncryptedPackage"].flatMap((letter) => [letter.charCodeAt(0), 0])
  const locked = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, ...new Array(600).fill(0), ...letters])
  expect(await fileTrouble(new File([locked], "offer.docx"))).toBe("locked")
  expect(await fileTrouble(new File([locked.slice(0, 500)], "offer.docx"))).toBeUndefined()
})
