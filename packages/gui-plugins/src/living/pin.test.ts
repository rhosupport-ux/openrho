import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import fs from "node:fs"
import path from "node:path"

/** The backdrop's commit these files were taken from. */
const commit = "561ee112e2c4b012c59ccff1958eaf8d57ad51bd"

const files = {
  "backdrop.js": "cbb037df13d030591fe3851c2cf3ac02b15caee394dc7211daa58c4548db949d",
  "rings.json": "c9c3ff893e1a370fc1862392343a16b43f3556e27bc4c3473181eafe9d00b0b6",
}

test(`the backdrop is exactly that of ${commit}`, () => {
  const root = path.join(import.meta.dir, "../../vendor/rho-backdrop")

  const found = Object.fromEntries(
    Object.keys(files).map((name) => [
      name,
      createHash("sha256")
        .update(fs.readFileSync(path.join(root, name)))
        .digest("hex"),
    ]),
  )

  expect(found).toEqual(files)
})
