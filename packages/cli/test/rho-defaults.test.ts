import { describe, expect, test } from "bun:test"
import fs from "fs"
import os from "os"
import path from "path"
import { parse } from "jsonc-parser"
import { RhoDefaults } from "../src/rho-defaults"

function folder() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "rho-defaults-"))
}

describe("rho defaults", () => {
  test("writes the starting config into an empty config folder", () => {
    const directory = path.join(folder(), "rho")

    RhoDefaults.seed(directory)

    const config = parse(fs.readFileSync(path.join(directory, "opencode.jsonc"), "utf8"))
    expect(config.plugins).toEqual(["-opencode.provider.opencode"])
  })

  test("leaves a folder that already has a config alone", () => {
    for (const name of ["opencode.json", "opencode.jsonc"]) {
      const directory = folder()
      fs.writeFileSync(path.join(directory, name), "{}")

      RhoDefaults.seed(directory)

      expect(fs.readdirSync(directory)).toEqual([name])
      expect(fs.readFileSync(path.join(directory, name), "utf8")).toBe("{}")
    }
  })
})
