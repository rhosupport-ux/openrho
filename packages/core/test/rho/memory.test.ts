import { Database } from "bun:sqlite"
import { expect, test } from "bun:test"
import { readdirSync, readFileSync, statSync, utimesSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { MemoryFolders } from "../../src/rho/memory/folders"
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
  for (const fragment of ["amber", "2026-12-21", "openrho:two", "vault_search", "skill_from_repeats"])
    expect(context).toContain(fragment)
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

const indexFile = (path: string) => Bun.file(join(path, "memory", "_meta", "index.db")).arrayBuffer()

test("one chat is forgotten for good, and its words leave the disk", async () => {
  await using temp = await tmpdir()
  const store = MemoryStore.open(temp.path)
  store.index(session("one", "Zirconium widget."))
  store.index(session("two", "Cobalt widget."))
  expect(store.chats().map((chat) => chat.note)).toEqual(["openrho:two", "openrho:one"])
  expect(store.entry("openrho:one")).toMatchObject({
    title: "Widget decisions",
    project: "/demo/sample",
    sessionID: "one",
    parts: [{ role: "user" }, { role: "assistant", text: expect.stringContaining("Zirconium") }],
  })
  expect(store.forgetNote("openrho:one")).toBeGreaterThan(0)
  expect(store.entry("openrho:one")).toBeUndefined()
  expect(store.needsIndex({ ...session("one", ""), updated: time + 1000 })).toBe(false)
  expect(
    Buffer.from(await indexFile(temp.path))
      .toString("latin1")
      .toLowerCase(),
  ).not.toContain("zirconium")
  expect(store.search({ query: "cobalt" }).hits).toBe(1)
})

test("everything of a project, and everything at all", async () => {
  await using temp = await tmpdir()
  const store = MemoryStore.open(temp.path)
  for (const id of ["one", "two"]) store.index(session(id, "Cobalt widget."))
  store.index(session("other", "Cobalt widget.", time, "other"))
  store.forgetAround("openrho:one", time + 1)
  expect(store.chats().map((chat) => chat.note)).toEqual(["openrho:other"])
  store.forgetEverything(time + 1)
  expect(
    Buffer.from(await indexFile(temp.path))
      .toString("latin1")
      .toLowerCase(),
  ).not.toContain("cobalt")
  expect(store.chats()).toEqual([])
  expect(store.needsIndex(session("old", "", time, "third"))).toBe(false)
  expect(store.needsIndex(session("new", "", time + 5, "third"))).toBe(true)
})

test("a chat's note is rewritten: recall says the new words, the old ones leave the disk, later turns still arrive", async () => {
  await using temp = await tmpdir()
  const store = MemoryStore.open(temp.path)
  store.index(session("one", "Zirconium widget."))
  const token = "ghp_" + "FakeOnly0123456789ABCDEF".repeat(2)

  expect(store.editNote("openrho:one", `The widget is cobalt. Key ${token}`, time, time + 10)).toBe(true)

  expect(store.entry("openrho:one")).toMatchObject({ at: time + 10, sessionID: "one", parts: [{ role: "note" }] })
  expect(store.entry("openrho:one")!.parts[0].text).toContain("The widget is cobalt.")
  expect(store.entry("openrho:one")!.parts[0].text).not.toContain(token)
  expect(store.chats()[0]).toMatchObject({ note: "openrho:one", at: time, excerpt: expect.stringContaining("cobalt") })
  expect(store.context({ id: "next", projectKey: "sample", started: time + 20 })).not.toContain("Zirconium")
  expect(store.search({ query: "zirconium" }).hits).toBe(0)
  expect(
    Buffer.from(await indexFile(temp.path))
      .toString("latin1")
      .toLowerCase(),
  ).not.toContain("zirconium")

  const later = session("one", "Zirconium widget.")
  store.index({
    ...later,
    updated: time + 100,
    turns: [...later.turns, { role: "user", at: time + 50, text: "And brass." }],
  })

  expect(store.entry("openrho:one")!.parts.map((part) => part.role)).toEqual(["note", "user"])
  expect(store.chats()[0].excerpt).toContain("cobalt")
  expect(store.chats()[0].excerpt).toContain("brass")
  expect(store.search({ query: "zirconium" }).hits).toBe(0)
})

test("only a chat that is there, while memory is on, can be rewritten", async () => {
  await using temp = await tmpdir()
  const store = MemoryStore.open(temp.path)
  store.index(session("one", "Zirconium widget."))

  expect(store.editNote("openrho:gone", "words", time)).toBe(false)
  expect(store.editNote("file:0123456789abcdef:a.md", "words", time)).toBe(false)
  expect(store.editNote("openrho:one", "   ", time)).toBe(false)
  store.setEnabled(false)
  expect(store.editNote("openrho:one", "words", time)).toBe(false)
})

test("deleting a rewritten note takes the person's words off the disk too, whichever way it is deleted", async () => {
  for (const remove of [
    (store: MemoryStore.Store) => store.forgetNote("openrho:one"),
    (store: MemoryStore.Store) => store.forget("sample", time + 20),
    (store: MemoryStore.Store) => store.forgetEverything(time + 20),
  ]) {
    await using temp = await tmpdir()
    const store = MemoryStore.open(temp.path)
    store.index(session("one", "Widget."))
    store.editNote("openrho:one", "Vanadium.", time, time + 10)

    remove(store)

    expect(
      Buffer.from(await indexFile(temp.path))
        .toString("latin1")
        .toLowerCase(),
    ).not.toContain("vanadium")
  }
})

test("the old words leave the disk also when the chat was stored after every turn, or edited twice", async () => {
  const bytes = async (folder: string) =>
    Buffer.from(await indexFile(folder))
      .toString("latin1")
      .toLowerCase()

  for (const remove of [
    (store: MemoryStore.Store) => store.editNote("openrho:one", "Cobalt.", time, time + 100),
    (store: MemoryStore.Store) => store.forgetNote("openrho:one"),
  ]) {
    await using temp = await tmpdir()
    const store = MemoryStore.open(temp.path)
    for (const turn of [0, 1, 2, 3, 4, 5]) store.index({ ...session("one", "Zirconium widget."), updated: time + turn })

    remove(store)

    expect(await bytes(temp.path)).not.toContain("zirconium")
  }

  await using temp = await tmpdir()
  const store = MemoryStore.open(temp.path)
  const chat = session("one", "Widget.")
  store.index(chat)
  store.editNote("openrho:one", "Vanadium.", time, time + 10)
  store.index({ ...chat, updated: time + 20, turns: [...chat.turns, { role: "user", at: time + 20, text: "More." }] })
  store.editNote("openrho:one", "Cobalt.", time + 20, time + 30)
  expect(await bytes(temp.path)).not.toContain("vanadium")
})

test("what was said after the person opened the note is kept when they save it", async () => {
  await using temp = await tmpdir()
  const store = MemoryStore.open(temp.path)
  const chat = session("one", "Make it blue.")
  const red = [
    { role: "user" as const, at: time + 10, text: "No, make it red." },
    { role: "assistant" as const, at: time + 11, text: "Red it is. ".repeat(200).trim() },
  ]
  const words = () => store.entry("openrho:one")!.parts.map((part) => part.text)
  store.index(chat)
  expect(store.entry("openrho:one")).toMatchObject({ seen: time })
  store.index({ ...chat, updated: time + 12, turns: [...chat.turns, ...red] })

  store.editNote("openrho:one", "Make it navy.", time, time + 20)

  expect(words().slice(0, 2)).toEqual(["Make it navy.", "No, make it red."])
  expect(words().slice(2).join("")).toBe(red[1].text)
  expect(store.chats()[0].excerpt).toContain("red")
  expect(store.entry("openrho:one")).toMatchObject({ at: time + 20, seen: time + 11 })

  store.index({
    ...chat,
    updated: time + 31,
    turns: [
      ...chat.turns,
      ...red,
      { role: "user", at: time + 15, text: "Begun before the save." },
      { role: "user", at: time + 30, text: "Thanks." },
    ],
  })

  expect(words()).toEqual([
    "Make it navy.",
    "No, make it red.",
    ...words().slice(2, -2),
    "Begun before the save.",
    "Thanks.",
  ])
  expect(words().join(" ")).not.toContain("blue")
  expect(store.entry("openrho:one")!.at).toBe(time + 31)
})

const rg = Bun.which("rg")

test.skipIf(!rg)("a folder is read, followed when it changes, and forgotten", async () => {
  await using temp = await tmpdir()
  const store = MemoryStore.open(join(temp.path, "data"))
  const folder = join(temp.path, "Shop notes")
  const put = (name: string, text: string) => Bun.write(join(folder, name), text)
  await put("delivery.md", "Drivers start at nine. password: hunter2hunter")
  await put("deep/menu.txt", "Tomato soup on Mondays.")
  await put(".env", "SECRET_THING=abc")
  await put("server.pem", "private words")
  await put("logo.png", "a\0b picture words")
  const found = await MemoryFolders.check(folder)
  expect(found).toMatchObject({ name: "Shop notes", repo: false })
  if (typeof found === "string") return
  store.addFolder(found)

  expect(await MemoryFolders.read(store, rg!, found.path)).toBe("ready")
  expect(store.folders()).toMatchObject([{ name: "Shop notes", files: 3, done: 3, readAt: expect.any(Number) }])
  const passage = store.search({ query: "drivers" }).passages[0]!
  expect(passage).toMatchObject({ session_topic: "delivery.md", project: "Shop notes", harness: "folder" })
  expect(store.entry(passage.note)).toMatchObject({ title: "delivery.md", path: join(found.path, "delivery.md") })
  expect(JSON.stringify(store.entry(passage.note))).not.toContain("hunter2")
  for (const query of ["SECRET_THING", "private", "picture"]) expect(store.search({ query }).hits).toBe(0)
  expect(store.context({ id: "x", projectKey: "sample", started: time })).not.toContain("Drivers")

  await put("delivery.md", "Drivers start at ten now.")
  await Bun.file(join(folder, "deep/menu.txt")).delete()
  await MemoryFolders.read(store, rg!, found.path)
  expect(store.search({ query: "nine" }).hits).toBe(0)
  expect(store.search({ query: "ten" }).hits).toBe(1)
  expect(store.search({ query: "tomato" }).hits).toBe(0)
  const meta = join(temp.path, "data", "memory", "_meta")
  const own = readdirSync(meta).filter((name) => name.startsWith("folder-"))
  expect(own).toHaveLength(1)
  expect(readFileSync(join(meta, own[0]!), "latin1").toLowerCase()).not.toContain("tomato")

  writeFileSync(join(meta, own[0]!), "power went out in the middle of this".repeat(400))
  expect(await MemoryFolders.read(store, rg!, found.path)).toBe("ready")
  expect(store.search({ query: "ten" }).hits).toBe(1)

  store.forgetNote(passage.note)
  await put("delivery.md", "Drivers start at eleven.")
  await MemoryFolders.read(store, rg!, found.path)
  expect(store.search({ query: "eleven" }).hits).toBe(0)

  store.removeFolder(found.path)
  expect(store.folders()).toEqual([])
  expect(await MemoryFolders.read(store, rg!, found.path)).toBe("stopped")
  await put("delivery.md", "Vanadium.")
  store.addFolder(found)
  await MemoryFolders.read(store, rg!, found.path)
  const note = store.search({ query: "vanadium" }).passages[0]!.note
  store.removeFolder(found.path)
  expect(store.search({ query: "vanadium" }).hits).toBe(0)
  expect(store.entry(note)).toBeUndefined()
  expect(store.read({ note })).toHaveProperty("error")
  expect(readdirSync(join(temp.path, "data", "memory", "_meta"))).toEqual(["index.db"])
})

test("a folder that is not there keeps what was read; the whole disk is no folder", async () => {
  await using temp = await tmpdir()
  const store = MemoryStore.open(join(temp.path, "data"))
  expect(await MemoryFolders.check(join(temp.path, "gone"))).toBe("missing")
  expect(await MemoryFolders.check("/")).toBe("too_big")
  expect(await MemoryFolders.check(homedir())).toBe("too_big")
  expect(await MemoryFolders.read(store, "rg", join(temp.path, "gone"))).toBe("missing")
})

test("two agents each remember only their own chats, Rho only its own, and the person sees all", async () => {
  await using temp = await tmpdir()
  const store = MemoryStore.open(temp.path)
  store.index({ ...session("duke", "Cobalt for the boat."), owners: ["duke"] })
  store.index({ ...session("vera", "Cobalt for the garden.", time + 1), owners: ["vera"] })
  store.index({ ...session("rho", "Cobalt for the house.", time + 2), owners: [""] })
  store.index({ ...session("both", "Cobalt for the shed.", time + 3), owners: ["duke", ""] })
  const notes = (owner?: string) =>
    store
      .search({ query: "cobalt" }, owner)
      .passages.map((passage) => passage.note)
      .toSorted()
  expect(notes("duke")).toEqual(["openrho:both", "openrho:duke"])
  expect(notes("vera")).toEqual(["openrho:vera"])
  expect(notes("")).toEqual(["openrho:both", "openrho:rho"])
  expect(notes("nobody")).toEqual([])
  expect(notes()).toHaveLength(4)
  expect(store.find({ query: "cobalt" }, "vera").sessions.map((item) => item.session)).toEqual(["vera"])
  expect(store.handoffs({}, "vera").handoffs.map((item) => item.handoff_id)).toEqual(["vera"])
  // Neither the note nor the chat's id opens what another agent was told.
  for (const note of ["openrho:duke", "duke"]) {
    expect(store.read({ note }, "vera")).toHaveProperty("error")
    expect(store.read({ note }, "")).toHaveProperty("error")
    expect(store.read({ note }, "duke")).toHaveProperty("text", expect.stringContaining("boat"))
  }
  // What a newer chat of another agent says is not even hinted at.
  expect(store.search({ query: "cobalt" }, "vera").passages[0]).not.toHaveProperty("newer_matching_note")
  const start = { id: "new", projectKey: "sample", started: time + 10 }
  expect(store.context(start, "vera")).toContain("garden")
  expect(store.context(start, "vera")).not.toContain("shed")
  expect(store.context(start, "nobody")).not.toContain("Previous session summary")
})

test("a chat keeps its agent through the person's edit and is nobody's once it is forgotten", async () => {
  await using temp = await tmpdir()
  const store = MemoryStore.open(temp.path)
  const one = { ...session("one", "Cobalt widget."), owners: ["duke"] }
  store.index(one)
  expect(store.editNote("openrho:one", "Amber, not cobalt.", time, time + 5)).toBe(true)
  expect(store.search({ query: "amber" }, "duke").hits).toBe(1)
  expect(store.search({ query: "amber" }, "").hits).toBe(0)
  using db = new Database(join(temp.path, "memory", "_meta", "index.db"), { readonly: true })
  const owners = () => db.query("SELECT * FROM openrho_owners").all()
  expect(owners()).toHaveLength(1)
  store.forgetNote("openrho:one")
  expect(owners()).toEqual([])
  store.index({ ...session("two", "Copper.", time + 10), owners: ["duke"] })
  store.forget("sample", time + 20)
  expect(owners()).toEqual([])
  store.index({ ...session("three", "Zinc.", time + 30), owners: ["duke"] })
  store.forgetEverything(time + 40)
  expect(owners()).toEqual([])
})

test("a chat from before agents had a memory of their own is Rho's until its agent is written down", async () => {
  await using temp = await tmpdir()
  const store = MemoryStore.open(temp.path)
  store.index({ ...session("old", "Cobalt widget."), owners: ["duke"] })
  expect(store.needsOwners("old")).toBe(false)
  using db = new Database(join(temp.path, "memory", "_meta", "index.db"))
  db.exec("DROP TABLE openrho_owners")
  const later = MemoryStore.open(temp.path)
  expect(later.needsOwners("old")).toBe(true)
  expect(later.needsOwners("unknown")).toBe(false)
  expect(later.search({ query: "cobalt" }, "").hits).toBe(1)
  expect(later.search({ query: "cobalt" }, "duke").hits).toBe(0)
  later.setOwners("old", ["duke"])
  expect(later.needsOwners("old")).toBe(false)
  expect(later.search({ query: "cobalt" }, "").hits).toBe(0)
  expect(later.search({ query: "cobalt" }, "duke").hits).toBe(1)
})

test("the folders the person gave memory are for every agent", async () => {
  await using temp = await tmpdir()
  const store = MemoryStore.open(temp.path)
  const path = join(temp.path, "notes")
  store.addFolder({ path, name: "notes", repo: false })
  store.putFiles(path, [{ path: "a.md", stamp: "1", at: time, text: "Cobalt recipe." }], [], {
    files: 1,
    done: 1,
    readAt: time,
  })
  for (const owner of ["duke", ""]) {
    const [found] = store.search({ query: "cobalt" }, owner).passages
    expect(found.harness).toBe("folder")
    expect(store.read({ note: found.note }, owner)).toHaveProperty("text", expect.stringContaining("recipe"))
  }
})
