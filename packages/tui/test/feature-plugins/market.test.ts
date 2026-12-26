import { expect, test } from "bun:test"
import { families } from "@openrho/app/marketplace/plugins-model"
import { choose, seenNow } from "../../src/feature-plugins/system/market"
import { marketRows } from "../../src/feature-plugins/system/market-list"

const empty = { servers: {}, running: [], added: [] }
const stranger = {
  id: "io.example/notes",
  title: "Notes",
  description: "Keeps notes",
  url: "https://notes.example/mcp",
  publisher: "Example",
}

test("the list is the desktop's: ours, the person's apps, the connectors, the public list", () => {
  const rows = marketRows(empty, "", [stranger])
  expect([...new Set(rows.map((row) => row.category))]).toEqual([
    "RHOBEAR",
    "Your apps",
    "Connectors",
    "Public list, made by others",
  ])
  expect(rows.map((row) => row.title)).toEqual(expect.arrayContaining(["Search", "DeskRho", "Composio", "Memory"]))
})

test("search narrows it, and what is added says so and leaves the add rows", () => {
  expect(marketRows(empty, "explain yourself", []).map((row) => row.title)).toEqual(["Memory"])
  const rows = marketRows(
    {
      servers: { "market-memory": { type: "local" } },
      running: [{ name: "market-memory", status: { status: "connected" } }],
      added: [families[0]!],
    },
    "",
    [],
  )
  expect(rows.filter((row) => row.category === "Connectors" && row.title === "Memory")).toEqual([])
  // By its name, not by the id it has in the settings.
  expect(rows.find((row) => row.title === "Memory")).toMatchObject({ category: "Yours", footer: "added ✓" })
  expect(rows.find((row) => row.title === "Search")!.footer).toBe("added ✓")
})

test("an app whose name another server of yours has stays listed and says so", () => {
  const rows = marketRows({ ...empty, servers: { composio: { type: "local" } } }, "composio", [])
  expect(rows.find((row) => row.category === "Your apps")).toMatchObject({ title: "Composio", footer: "name in use" })
})

// The engine applies a write a moment after it answers: `late` is how many reads still show the settings from before.
function fake(yes: boolean, project: object[] = [], late = 0) {
  const writes: unknown[] = []
  const questions: { title: string; message: string }[] = []
  const toasts: string[] = []
  const opened: string[] = []
  const context = {
    ui: {
      dialog: {
        confirm: async (input: { title: string; message: string }) => {
          questions.push(input)
          return yes
        },
      },
      toast: { show: (input: { message: string }) => toasts.push(input.message) },
    },
    location: { directory: "/work" },
    client: {
      // The settings as the write left them, with the project's own rules on top.
      config: {
        get: async () => {
          const written = writes.length && late-- <= 0 ? writes.at(-1) : undefined
          const patch = (written as { update?: { mcp?: object; permissions?: object[] } } | undefined)?.update
          return [
            {
              type: "document",
              writable: true,
              info: { mcp: patch?.mcp, permissions: [...(patch?.permissions ?? []), ...project] },
            },
          ]
        },
      },
      mcp: { list: async () => ({ data: [] }) },
      experimental: {
        config: {
          update: async (patch: unknown) => void writes.push({ update: patch }),
          save: async (input: unknown) => void writes.push({ save: input }),
        },
      },
    },
  }
  const open = { url: (url: string) => opened.push(url), server: (name: string) => opened.push(name) }
  const pick = (picked: Parameters<typeof choose>[3], seen: object = {}) =>
    choose(context as never, { ...empty, written: [], ...seen }, [stranger], picked, open)
  return { writes, questions, toasts, opened, pick }
}

test("nothing is written when the person says no", async () => {
  const app = fake(false)
  await app.pick({ type: "family", id: "search" })
  await app.pick({ type: "app", server: "composio" })
  await app.pick({ type: "listing", id: "memory" })
  await app.pick({ type: "public", id: stranger.id })
  expect(app.questions.map((question) => question.title)).toEqual([
    "Add Search?",
    "Add Composio?",
    "Add Memory?",
    "Add Notes?",
  ])
  expect(app.writes).toEqual([])
})

test("adding a stranger's server saves it with tools that ask first, then shows it connecting", async () => {
  const app = fake(true)
  await app.pick({ type: "public", id: stranger.id })
  const patch = (app.writes[0] as { update: { mcp: { servers: object }; permissions: { effect: string }[] } }).update
  const server = Object.keys(patch.mcp.servers)[0]!
  expect(server.startsWith("pub_")).toBe(true)
  expect(patch.permissions).toEqual([{ action: `${server}_*`, resource: "*", effect: "ask" }] as never)
  expect(app.opened).toEqual([server])
})

test("one of ours keeps the parts already added", async () => {
  const app = fake(true)
  await app.pick({ type: "family", id: "vision" }, { added: [families[0]!], written: [families[0]!] })
  const patch = (app.writes[0] as { update: { permissions: { action: string }[] } }).update
  expect(patch.permissions.map((rule) => rule.action)).toEqual(
    expect.arrayContaining(["rhobear_web_*", "rhobear_sight_*"]),
  )
  expect(app.opened).toEqual(["rhobear"])
})

test("one of ours whose settings show a moment later is still added and signed in", async () => {
  const app = fake(true, [], 3)
  await app.pick({ type: "family", id: "shaperho" })
  expect(app.opened).toEqual(["rhobear"])
  expect(app.toasts).toEqual(["Added. Sign in here if it asks."])
})

test("a family the project's own settings keep off is not reported as added", async () => {
  const app = fake(true, [{ action: "rhobear_sight_*", resource: "*", effect: "deny" }])
  await app.pick({ type: "family", id: "vision" })
  expect(app.toasts).toEqual(["This project's own settings keep Vision off."])
  expect(app.opened).toEqual([])
})

test("a program that runs here is saved in the person's own settings, pinned to its version", async () => {
  const app = fake(true)
  await app.pick({ type: "listing", id: "memory" })
  expect(app.writes[0]).toEqual({
    save: {
      entry: {
        kind: "connector",
        id: "market-memory",
        config: { type: "local", command: ["npx", "-y", "@modelcontextprotocol/server-memory@2.2.3"] },
      },
    },
  })
  expect(app.writes[1]).toEqual({
    update: { permissions: [{ action: "market-memory_*", resource: "*", effect: "ask" }] },
  })
})

test("ours say added only once our connector is in the settings, as on the desktop", async () => {
  const seen = (servers: object) =>
    seenNow({
      location: { directory: "/work" },
      client: {
        config: { get: async () => [{ type: "document", writable: true, info: { mcp: { servers } } }] },
        mcp: { list: async () => ({ data: [] }) },
      },
    } as never)

  expect((await seen({})).added).toEqual([])
  expect((await seen({ rhobear: { type: "remote", url: "https://elsewhere.example/mcp" } })).added).toEqual([])
  expect((await seen({ rhobear: { type: "remote", url: "https://api.rhobear.ai/mcp" } })).added).toEqual([...families])
})
