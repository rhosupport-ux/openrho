import { expect, test } from "bun:test"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { databasePath } from "../src/database-path"

// Our names as they are after the rename; OPENRHO_DB is how a test names the file before it.
test("an earlier database is used where only it exists", () => {
  const data = mkdtempSync(path.join(tmpdir(), "db-path-"))
  const before = process.env.OPENRHO_DB
  process.env.OPENRHO_DB = "openrho.db"

  expect(databasePath(data)).toBe(path.join(data, "openrho.db"))
  writeFileSync(path.join(data, "openrho.db"), "")
  expect(databasePath(data)).toBe(path.join(data, "openrho.db"))
  writeFileSync(path.join(data, "openrho.db"), "")
  expect(databasePath(data)).toBe(path.join(data, "openrho.db"))

  if (before === undefined) delete process.env.OPENRHO_DB
  else process.env.OPENRHO_DB = before
  rmSync(data, { recursive: true, force: true })
})
