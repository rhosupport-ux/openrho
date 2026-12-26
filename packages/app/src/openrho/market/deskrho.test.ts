import { expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { dict } from "../../runtime/i18n/en"

const read = (file: string) => fs.readFileSync(path.join(import.meta.dir, file), "utf8")

test("DeskRho wears the drawn sign everywhere in the market, not the glass picture", () => {
  for (const file of ["front.tsx", "marks.ts", "addons.tsx", "plans.tsx"]) {
    expect(read(file)).toContain("brand/rb-sign-deskrho.svg")
    expect(read(file)).not.toContain("marks/deskrho")
  }
})

test("DeskRho is a number for you and your AI, and is never said to answer for you", () => {
  expect(dict["openrho.market.front.deskrho.line"]).toBe("It calls you when it needs a yes.")
  const said = Object.entries(dict).filter(([key]) => key.includes("deskrho"))
  expect(said.filter(([, words]) => /answers/i.test(words))).toEqual([])
})
