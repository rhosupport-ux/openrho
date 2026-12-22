import { Database } from "bun:sqlite"
import { expect, test } from "bun:test"
import { statSync, utimesSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { MemoryStore } from "../../src/rho/memory/store.bun"
import { tmpdir } from "../fixture/tmpdir"

const time = Date.UTC(2026, 11, 20)

function session(id: string, text: string, at = time, projectKey = "sample") {
  return {
    id,
    projectKey,
    project: "/demo/" + projectKey,
    topic: "Widget decisions",
    started: at,
    updated: at,
    turns: [
      { role: "user", at, text: "Decide the widget palette." },
      { role: "assistant", at, text, tools: ["file_read"] },
    ],
  } as const
}

test("first run creates a private vault v3 index with a single tenant", async () => {
  await using temp = await tmpdir()
  const store = MemoryStore.open(temp.path)
  const root = join(temp.path, "memory")
  const path = join(root, "_meta", "index.db")
  if (process.platform !== "win32") {
    expect(statSync(root).mode & 0o777).toBe(0o700)
    expect(statSync(path).mode & 0o777).toBe(0o600)
  }
  using db = new Database(path, { readonly: true })
  expect(db.query("SELECT value FROM meta WHERE key = 'version'").get()).toEqual({ value: "3" })
  expect(db.query("SELECT value FROM meta WHERE key = 'tenant'").get()).toEqual({ value: store.tenant })
  expect(db.query("SELECT name FROM pragma_table_info('chunks')").all()).toContainEqual({ name: "tenant" })
})

test("indexes a scrubbed session once per revision, with only text and tool names", async () => {
  await using temp = await tmpdir()
  const store = MemoryStore.open(temp.path)
  const token = "ghp_" + "FakeOnly0123456789ABCDEF".repeat(2)
  const custom = "A1bcD2efG3hiJ4klM5noP6qr"
  const input = {
    ...session("one", "Cobalt widget " + token),
    turns: [
      { role: "user", at: time, text: "password is " + custom },
      { role: "assistant", at: time, text: "Cobalt widget " + token + " " + custom, tools: ["file_read"] },
    ],
  } as const
  store.index(input)
  expect(store.needsIndex(input)).toBe(false)
  store.index(input)
  const result = store.read({ note: "one" })
  expect(result).toHaveProperty("text", expect.stringContaining("file_read"))
  expect(JSON.stringify(result)).not.toContain(token)
  expect(JSON.stringify(result)).not.toContain(custom)
  const db = await Bun.file(join(temp.path, "memory", "_meta", "index.db")).arrayBuffer()
  expect(Buffer.from(db).includes(token)).toBe(false)
  expect(Buffer.from(db).includes(custom)).toBe(false)
  expect(store.search({ query: "cobalt" }).hits).toBe(1)
})

test("search, session cards, paginated reads and handoffs use vault tool shapes", async () => {
  await using temp = await tmpdir()
  const store = MemoryStore.open(temp.path)
  store.index(session("one", "Cobalt is the widget accent. " + "Detail ".repeat(110)))
  store.index(session("two", "Cobalt accent for another project.", time + 1, "other"))
  expect(store.search({ query: "cobalt accent", project: "sample", harness: "openrho" })).toMatchObject({
    hits: 1,
    passages: [
      {
        date: "2026-12-20",
        project: "/demo/sample",
        note: "openrho:one",
        excerpt: expect.stringContaining("<<Cobalt>>"),
      },
    ],
  })
  expect(store.find({ query: "cobalt", limit: 1 })).toMatchObject({ hits: 1, sessions: [{ matching_passages: 1 }] })
  expect(store.read({ note: "openrho:one", offset: 3, limit: 500 })).toMatchObject({ offset: 3, next_offset: 503 })
  expect(store.handoffs({ project: "sample" })).toMatchObject({
    count: 1,
    status_filter: "ready",
    handoffs: [{ handoff_id: "one", summary: expect.stringContaining("Cobalt") }],
  })
  expect(store.handoffs({ status: "failed" }).count).toBe(0)
})

test("startup context stays with its project and search marks the newest competing note", async () => {
  await using temp = await tmpdir()
  const store = MemoryStore.open(temp.path)
  store.index(session("one", "Use cobalt for the widget."))
  store.index(session("two", "Use amber for the widget.", time + 86400000))
  store.index(session("three", "Use crimson for the widget.", time + 2 * 86400000, "other"))
  const context = store.context({ id: "four", projectKey: "sample", started: time + 3 * 86400000 })
  for (const fragment of ["amber", "2026-12-21", "openrho:two", "vault_search"]) expect(context).toContain(fragment)
  expect(store.context({ id: "two", projectKey: "sample", started: time + 86400000 })).not.toContain("crimson")
  expect(store.search({ query: "widget", project: "sample" }).passages).toContainEqual(
    expect.objectContaining({ note: "openrho:two", newest_matching_note: true }),
  )
})

test("off suppresses reads and writes, and forgotten project history cannot backfill", async () => {
  await using temp = await tmpdir()
  const store = MemoryStore.open(temp.path)
  const old = session("one", "Cobalt widget.")
  store.index(old)
  store.index(session("other", "Other widget.", time, "other"))
  store.setEnabled(false, time + 10)
  const paused = session("paused", "Hidden widget.", time + 11)
  store.index(paused)
  expect(store.enabled()).toBe(false)
  expect(store.search({ query: "widget" }).hits).toBe(0)
  expect(store.context({ id: "new", projectKey: "sample", started: time + 15 })).toBeUndefined()
  store.setEnabled(true, time + 20)
  expect(store.needsIndex(paused)).toBe(false)
  store.forget("sample", time + 30)
  expect(store.needsIndex(old)).toBe(false)
  expect(store.read({ note: "one" })).toHaveProperty("error")
  expect(store.search({ query: "widget" }).passages).toEqual([expect.objectContaining({ project: "/demo/other" })])
  store.index(session("new", "Copper widget.", time + 31))
  expect(store.read({ note: "new" })).toHaveProperty("text", expect.stringContaining("Copper"))
})

test("startup context carries the person's standing rules with their date and source", async () => {
  await using temp = await tmpdir()
  const store = MemoryStore.open(temp.path)
  expect(store.context({ id: "one", projectKey: "sample", started: time })).not.toContain("Standing rules")
  const rules = join(temp.path, "memory", "RULES.md")
  writeFileSync(rules, "- Never push to main.\n- token: " + "Zq9" + "Lm2Xv8Rt4Wp6Ny1Kd5\n")
  utimesSync(rules, new Date(time), new Date(time))
  const context = store.context({ id: "one", projectKey: "sample", started: time })
  for (const fragment of ["Standing rules", "Never push to main.", "memory/RULES.md", "2026-12-20"])
    expect(context).toContain(fragment)
  expect(context).not.toContain("Zq9Lm2Xv8Rt4Wp6Ny1Kd5")
  store.setEnabled(false)
  expect(store.context({ id: "one", projectKey: "sample", started: time })).toBeUndefined()
})
