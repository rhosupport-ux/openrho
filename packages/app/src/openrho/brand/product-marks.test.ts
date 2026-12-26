import { expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"

const packages = path.join(import.meta.dir, "../../../..")

/** Every screen source of the app and what is drawn into it; tests are not screens. */
const sources = ["app/src", "desktop/src", "gui-plugins/src", "ui/src", "session-ui/src"].flatMap((root) =>
  fs
    .readdirSync(path.join(packages, root), { recursive: true, encoding: "utf8" })
    .filter((file) => /\.(tsx?|css|html)$/.test(file) && !/\.test\.tsx?$/.test(file))
    .map((file) => path.join(root, file)),
)

// A product shows its sign from product-marks.ts. The design folder's marks are older drawings and glass pictures.
const old = /product-mark-?\d*[\w-]*\.(png|webp|jpe?g)|rhobear-design\/(marks|icons)\/[\w/.-]+/

test("no screen takes a glass picture or an old product mark", () => {
  const found = sources.filter((file) => old.test(fs.readFileSync(path.join(packages, file), "utf8")))

  expect(found).toEqual([])
})

const read = (file: string) => fs.readFileSync(path.join(packages, "app/src/openrho", file), "utf8")

test("the shop window draws a product's own sign, never a place's", () => {
  for (const file of ["market/front.tsx", "market/marks.ts", "market/plans.tsx", "market/addons.tsx"])
    expect(read(file)).not.toContain("parts/place-signs")
})

test("DeskRho's drawn sign is the same set A drawing as its product sign", () => {
  const drawn = /\sd="([^"]+)"/.exec(read("brand/rb-sign-deskrho.svg"))![1]

  expect(read("brand/product-marks.ts")).toContain(drawn)
})

// A picture with no size of its own grows to fill whatever holds it, as DeskRho's did on its page.
test("DeskRho's drawn sign says how big it is", () => {
  expect(read("brand/rb-sign-deskrho.svg")).toMatch(/<svg[^>]* width="128" height="128"/)
})
