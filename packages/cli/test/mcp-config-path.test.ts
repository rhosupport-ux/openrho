import { expect, test } from "bun:test"
import fs from "fs"
import os from "os"
import path from "path"
import { resolveConfigPath } from "../src/commands/handlers/mcp/add"

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), "mcp-config-path-"))

test("a new connector goes into our own settings file, or the one that is there", async () => {
  const empty = folder()
  expect(await resolveConfigPath(empty)).toBe(path.join(empty, "openrho.jsonc"))

  for (const name of [
    "openrho.json",
    "openrho.jsonc",
    "openrho.json",
    ".openrho/openrho.json",
    ".openrho/openrho.jsonc",
  ]) {
    const directory = folder()
    const file = path.join(directory, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, "{}")
    expect(await resolveConfigPath(directory)).toBe(file)
  }
})
