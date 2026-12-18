import { expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"

// OpenRho is a hard fork: the AI package carries no provider for OpenCode's own service (Zen, Go, hosted decisions).
const root = path.join(import.meta.dir, "..")

test("no OpenCode service provider entrypoint, source or catalog", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"))
  expect(Object.keys(manifest.exports).filter((key) => key.startsWith("./providers/opencode"))).toEqual([])
  expect(fs.existsSync(path.join(root, "src/providers/opencode.ts"))).toBe(false)
  expect(fs.existsSync(path.join(root, "src/providers/opencode"))).toBe(false)
  expect(fs.existsSync(path.join(root, "src/providers/catalog/opencode.json"))).toBe(false)
})
