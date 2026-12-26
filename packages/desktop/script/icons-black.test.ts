import { expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { inflateSync } from "node:zlib"

// The mark is silver on black everywhere: no icon the program or the web app ships may stand on the old navy tile.
const packages = path.join(import.meta.dir, "../..")

const files = ["desktop/icons", "ui/src/assets/favicon", "app/vendor/openrho-marks"].flatMap((root) =>
  fs
    .readdirSync(path.join(packages, root), { recursive: true, encoding: "utf8" })
    .filter((file) => /\.(png|ico|icns|svg|xml|json|webmanifest)$/.test(file))
    .map((file) => path.join(root, file)),
)

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

// A .png is one picture; an .ico and an .icns hold several.
const pictures = (bytes: Buffer): Buffer[] => {
  const found: Buffer[] = []

  for (let at = bytes.indexOf(PNG); at !== -1; at = bytes.indexOf(PNG, at + 8)) found.push(bytes.subarray(at))

  return found
}

/** Whether any pixel of an 8-bit RGB or RGBA PNG is exactly the old navy, #10192E. */
function navy(png: Buffer) {
  const data: Buffer[] = []

  for (let at = 8; ; at += 12 + png.readUInt32BE(at)) {
    const type = png.toString("latin1", at + 4, at + 8)

    if (type === "IDAT") data.push(png.subarray(at + 8, at + 8 + png.readUInt32BE(at)))

    if (type === "IEND") break
  }
  // Anything else would be read wrongly, so it fails here instead of passing unread.

  if (png[24] !== 8 || (png[25] !== 2 && png[25] !== 6)) throw new Error(`a PNG this test cannot read: ${png[25]}`)

  const step = png[25] === 6 ? 4 : 3
  const stride = png.readUInt32BE(16) * step
  const raw = inflateSync(Buffer.concat(data))
  let above = Buffer.alloc(stride)

  for (let row = 0; row < png.readUInt32BE(20); row++) {
    const filter = raw[row * (stride + 1)]
    const line = Buffer.from(raw.subarray(row * (stride + 1) + 1, (row + 1) * (stride + 1)))

    for (let i = 0; i < stride; i++) {
      const left = i >= step ? line[i - step]! : 0
      const up = above[i]!
      const corner = i >= step ? above[i - step]! : 0

      if (filter === 1) line[i] = line[i]! + left

      if (filter === 2) line[i] = line[i]! + up

      if (filter === 3) line[i] = line[i]! + ((left + up) >> 1)

      if (filter === 4) line[i] = line[i]! + paeth(left, up, corner)
    }

    for (let i = 0; i < stride; i += step)
      if (line[i] === 0x10 && line[i + 1] === 0x19 && line[i + 2] === 0x2e) return true
    above = line
  }

  return false
}

function paeth(left: number, up: number, corner: number) {
  const guess = left + up - corner
  const [a, b, c] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)]

  if (a <= b && a <= c) return left

  return b <= c ? up : corner
}

test("no icon stands on the old navy tile", () => {
  const found = files.filter((file) => {
    const bytes = fs.readFileSync(path.join(packages, file))
    // #10192E as text: hex, or the same colour in the Mac's Display P3.

    if (/\.(svg|xml|json|webmanifest)$/.test(file)) return /10192e|0\.070,0\.097,0\.174/i.test(bytes.toString())

    return pictures(bytes).some(navy)
  })

  expect(found).toEqual([])
})
