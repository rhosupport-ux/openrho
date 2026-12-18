import { expect, test } from "bun:test"
import { SchemaURL } from "../src/config/schema"
import { RhoDefaults } from "../src/rho-defaults"
import { mkdtempSync, readFileSync, readdirSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { parse } from "jsonc-parser"
import { generate } from "../../schema/script/config-schema"
import desktopTheme from "../../ui/src/theme/desktop-theme.schema.json"

// OpenRho is a hard fork: the schemas its config and theme files name are the ones RHOBEAR hosts, never OpenCode's.
const base = "https://models.rhobear.ai/schemas/openrho/"

test("config and theme files name RHOBEAR's hosted schemas", async () => {
  expect(SchemaURL).toBe(`${base}cli.json`)
  const directory = mkdtempSync(path.join(os.tmpdir(), "rho-defaults-"))
  RhoDefaults.seed(directory)
  const [seeded] = readdirSync(directory)
  expect(parse(readFileSync(path.join(directory, seeded), "utf8")).$schema).toBe(`${base}config.json`)
  expect((await generate()).$id).toBe(`${base}config.json`)
  expect(desktopTheme.$id).toBe(`${base}desktop-theme.json`)
  expect(desktopTheme.title).not.toContain("OpenCode")
})
