import { expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { connectorsFor, fillsRow } from "../model"

const read = (file: string) => fs.readFileSync(path.join(import.meta.dir, file), "utf8")

test("DeskRho wears its drawn sign in one ink, which turns over at night", () => {
  const sign = read("../../brand/rb-sign-deskrho.svg")

  // `rb-sign` is what index.css looks for to turn the ink over on a dark screen.
  expect(sign).toContain('id="rb-sign"')
  expect(sign.match(/fill="[^"]+"/g)).toEqual(['fill="#1d1d1f"'])
  expect(read("hands.tsx")).toContain("brand/rb-sign-deskrho.svg")
  expect(read("hands.tsx")).not.toContain("marks/deskrho")
})

test("only the odd last tile of a group has its row to itself", () => {
  const rows = connectorsFor("business_owner")

  expect(rows.filter((_, index) => fillsRow(rows, index)).map((row) => row.id)).toEqual(
    rows
      .filter((row) => row.group === "ours")
      .slice(-1)
      .map((row) => row.id),
  )
})
