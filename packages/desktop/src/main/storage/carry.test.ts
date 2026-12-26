import { expect, test } from "bun:test"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { sql } from "drizzle-orm"

import { carrySettingsFile, carryState, dropEarlierSettings, KEPT_FOR_MS } from "./carry"
import { openDatabase } from "./database"
import { createStateStore } from "./state"

test("saved state under earlier names is copied to ours once, and stays", () => {
  const root = mkdtempSync(path.join(tmpdir(), "carry-"))
  const opened = openDatabase(path.join(root, "drafts.sqlite"))
  opened.db.run(
    sql`INSERT INTO state (name, key, value, updated_at) VALUES ('opencode.global.dat', 'theme', 'dark', 1)`,
  )
  opened.db.run(sql`INSERT INTO document (key, value) VALUES ('opencode.draft.a.dat:prompt', 'half a thought')`)

  carryState(opened.db, "openrho.")
  opened.db.run(sql`DELETE FROM document WHERE key LIKE 'openrho.%'`)
  carryState(opened.db, "openrho.")

  expect(opened.db.all(sql`SELECT name, value FROM state WHERE name LIKE '%.dat' ORDER BY name`)).toEqual([
    { name: "opencode.global.dat", value: "dark" },
    { name: "openrho.global.dat", value: "dark" },
  ])
  expect(opened.db.all(sql`SELECT key FROM document`)).toEqual([{ key: "opencode.draft.a.dat:prompt" }])

  carryState(opened.db, "openrho.", Date.now() + KEPT_FOR_MS + 60_000)
  expect(opened.db.all(sql`SELECT name FROM state WHERE name LIKE '%.dat'`)).toEqual([{ name: "openrho.global.dat" }])
  // A draft under the earlier name with none under ours comes along first, as one written after going back would.
  expect(opened.db.all(sql`SELECT key FROM document`)).toEqual([{ key: "openrho.draft.a.dat:prompt" }])
  opened.close()
  rmSync(root, { recursive: true, force: true })
})

test("an earlier settings file is copied to ours and stays", () => {
  const root = mkdtempSync(path.join(tmpdir(), "carry-"))
  writeFileSync(path.join(root, "opencode.settings"), '{"zoomLevel":2}')

  carrySettingsFile(path.join(root, "openrho.settings"), "openrho.")

  expect(readFileSync(path.join(root, "openrho.settings"), "utf8")).toBe('{"zoomLevel":2}')
  expect(existsSync(path.join(root, "opencode.settings"))).toBe(true)

  dropEarlierSettings(path.join(root, "openrho.settings"), "openrho.")

  expect(existsSync(path.join(root, "opencode.settings"))).toBe(false)
  expect(existsSync(path.join(root, "openrho.settings"))).toBe(true)
  rmSync(root, { recursive: true, force: true })
})

test("what a person removes goes under the earlier name too", () => {
  const root = mkdtempSync(path.join(tmpdir(), "carry-"))
  const opened = openDatabase(path.join(root, "drafts.sqlite"))
  opened.db.run(sql`INSERT INTO state (name, key, value, updated_at)
    VALUES ('opencode.global.dat', 'key', 'x', 1), ('openrho.global.dat', 'key', 'x', 1),
      ('opencode.window.a.dat', 'tab', 'y', 1), ('openrho.window.a.dat', 'tab', 'y', 1)`)
  const store = createStateStore(opened.db, { prefix: "openrho." })

  store.delete("openrho.global.dat", "key")
  store.clear("openrho.window.a.dat")
  store.flush()

  expect(opened.db.all(sql`SELECT name FROM state`)).toEqual([])
  store.close()
  opened.close()
  rmSync(root, { recursive: true, force: true })
})

test("what an earlier release wrote after the copy comes along before the old rows go, add-ons too", () => {
  const root = mkdtempSync(path.join(tmpdir(), "carry-"))
  const opened = openDatabase(path.join(root, "drafts.sqlite"))
  opened.db.run(sql`INSERT INTO state (name, key, value, updated_at) VALUES ('opencode.global.dat', 'a', 'old', 1)`)
  opened.db.run(sql`INSERT INTO plugin (id, enabled) VALUES ('opencode.browser', 0)`)
  carryState(opened.db, "openrho.", 10)
  opened.db.run(
    sql`UPDATE state SET value = 'typed after going back', updated_at = 20 WHERE name = 'opencode.global.dat'`,
  )

  carryState(opened.db, "openrho.", 10 + KEPT_FOR_MS + 1)

  expect(opened.db.all(sql`SELECT name, value FROM state WHERE name LIKE '%.dat'`)).toEqual([
    { name: "openrho.global.dat", value: "typed after going back" },
  ])
  expect(opened.db.all(sql`SELECT enabled FROM plugin WHERE id = 'openrho.browser'`)).toEqual([{ enabled: 0 }])
  opened.close()
  rmSync(root, { recursive: true, force: true })
})
