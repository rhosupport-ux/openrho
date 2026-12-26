import fs from "node:fs/promises"
import path from "node:path"
import { expect, test } from "bun:test"
import { insideLocation } from "@openrho/core/config/plugin/agent"
import { Effect } from "effect"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { startServer } from "./fixture/server"

const setup = Effect.gen(function* () {
  const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-agent-save-")))
  const global = path.join(tmp.path, "global")
  yield* Effect.promise(async () => {
    await fs.mkdir(path.join(global, "agents"), { recursive: true })
    await fs.writeFile(
      path.join(global, "agents", "hand.md"),
      `---\ndescription: Made by hand\nmode: primary\npermissions:\n  - { action: skill, resource: "x-*", effect: deny }\n---\n\nBe kind.\n`,
    )
    await fs.writeFile(path.join(global, "agents", "older.md"), `---\ndescription: V1\ntemperature: 0.2\n---\n\nHi.\n`)
  })
  const server = yield* startServer(global, { watch: true })
  const call = (method: string, route: string, body?: unknown) =>
    Effect.promise(async () => {
      const response = await fetch(new URL(route, server.base), {
        method,
        headers: { ...server.headers, "content-type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const text = await response.text()
      return { status: response.status, body: text ? JSON.parse(text) : undefined }
    })
  const listed = call("GET", "/api/agent").pipe(
    Effect.map((value) => value.body.data as { id: string; name: string; system?: string; permissions: object[] }[]),
  )
  const until = Effect.fnUntraced(function* (id: string, there: boolean) {
    for (let count = 0; count < 60; count++) {
      const agents = yield* listed
      if (agents.some((agent) => agent.id === id) === there) return agents.find((agent) => agent.id === id)
      yield* Effect.promise(() => Bun.sleep(50))
    }
    throw new Error(`${id} never ${there ? "came" : "went"}`)
  })
  return { global, call, until }
})

const helper = {
  name: "Shop helper",
  description: "Knows the shop",
  instructions: "Prices end in 95.",
  model: "rhobear/glm-5.3#high",
  folders: [
    { path: "/work/shop", change: true },
    { path: "/work/shop/old", change: false },
  ],
  may: { change: false, run: false, web: true },
  skills: ["honest-prices", "neat-spacing"],
}

it.live("keeps an agent as a file of the person's own, and gives it back as it was", () =>
  Effect.gen(function* () {
    const { call, until, global } = yield* setup
    expect(yield* call("POST", "/api/experimental/agent", helper)).toEqual({ status: 200, body: { id: "shop-helper" } })
    const agent = yield* until("shop-helper", true)
    expect(agent?.name).toBe("Shop helper")
    expect(agent?.system).toContain("honest-prices, neat-spacing")
    expect(agent?.permissions).toContainEqual({ action: "edit", resource: "/work/shop/old/*", effect: "deny" })
    expect((yield* call("GET", "/api/experimental/agent/shop-helper")).body).toEqual({ id: "shop-helper", ...helper })

    const changed = { ...helper, id: "shop-helper", name: "Shop", folders: [], skills: [], model: undefined }
    expect((yield* call("POST", "/api/experimental/agent", changed)).body).toEqual({ id: "shop-helper" })
    const again = (yield* call("GET", "/api/experimental/agent/shop-helper")).body
    expect(again).toMatchObject({ name: "Shop", folders: [], skills: [], instructions: helper.instructions })
    expect(again.model).toBeUndefined()

    expect((yield* call("DELETE", "/api/experimental/agent/shop-helper")).status).toBe(204)
    yield* until("shop-helper", false)
    expect(yield* Effect.promise(() => fs.readdir(path.join(global, "agents")))).not.toContain("shop-helper.md")
  }),
)

it.live("keeps rules written by hand and leaves alone what the form cannot hold", () =>
  Effect.gen(function* () {
    const { call, global } = yield* setup
    const hand = (yield* call("GET", "/api/experimental/agent/hand")).body
    expect(hand).toMatchObject({ name: "hand", instructions: "Be kind.", may: { change: true, run: true, web: true } })
    yield* call("POST", "/api/experimental/agent", { ...hand, instructions: 'Be kind.\n---\nmode: "subagent"' })
    const text = yield* Effect.promise(() => fs.readFile(path.join(global, "agents", "hand.md"), "utf8"))
    expect(text).toContain('{"action":"skill","resource":"x-*","effect":"deny"}')
    expect(text).toContain('mode: "primary"')

    for (const id of ["older", "build", "../secret", "nobody"]) {
      expect((yield* call("GET", `/api/experimental/agent/${encodeURIComponent(id)}`)).status).toBe(404)
      expect((yield* call("DELETE", `/api/experimental/agent/${encodeURIComponent(id)}`)).status).toBe(404)
      expect((yield* call("POST", "/api/experimental/agent", { ...helper, id })).status).toBe(404)
    }
    // A name that is taken by an agent of the app gets a number.
    expect((yield* call("POST", "/api/experimental/agent", { ...helper, name: "General" })).body).toEqual({
      id: "general-2",
    })
  }),
)

const face = "data:image/webp;base64,UklGRhoAAABXRUJQVlA4TA0AAAAvAAAAEAcQERGIiP4HAA=="

it.live("keeps the person's own picture for an agent in the agent's file, and the list carries it", () =>
  Effect.gen(function* () {
    const { call, until, global } = yield* setup
    yield* call("POST", "/api/experimental/agent", helper)
    yield* until("shop-helper", true)
    const pictured = Effect.fnUntraced(function* (want: string | undefined) {
      for (let count = 0; count < 60; count++) {
        const found = (yield* until("shop-helper", true)) as { picture?: string } | undefined
        if (found?.picture === want) return
        yield* Effect.promise(() => Bun.sleep(50))
      }
      throw new Error(`the list never showed ${want}`)
    })

    expect((yield* call("PUT", "/api/experimental/agent/shop-helper/picture", { picture: face })).status).toBe(204)
    yield* pictured(face)
    // Saving the form afterwards keeps it.
    yield* call("POST", "/api/experimental/agent", { ...helper, id: "shop-helper", name: "Shop" })
    const file = path.join(global, "agents", "shop-helper.md")
    expect(yield* Effect.promise(() => fs.readFile(file, "utf8"))).toContain(face)

    expect((yield* call("PUT", "/api/experimental/agent/shop-helper/picture", {})).status).toBe(204)
    yield* pictured(undefined)
    expect(yield* Effect.promise(() => fs.readFile(file, "utf8"))).not.toContain("picture:")

    // Only a small picture, never an address or words.
    for (const picture of ["https://example.com/a.png", "data:text/html;base64,AAAA", `${face}${"A".repeat(300_000)}`])
      expect((yield* call("PUT", "/api/experimental/agent/shop-helper/picture", { picture })).status).toBe(400)
    // One of the app's own agents has no file to keep it in.
    expect((yield* call("PUT", "/api/experimental/agent/build/picture", { picture: face })).status).toBe(404)
  }),
)

test("a rule for a whole path also counts for a chat that runs there", () => {
  const deny = (resource: string) => ({ action: "edit", resource, effect: "deny" }) as const
  const seen = (resource: string, directory: string) =>
    insideLocation([deny(resource)], directory).map((rule) => rule.resource)
  expect(seen("/work/shop/*", "/work/shop")).toEqual(["/work/shop/*", "*"])
  expect(seen("/work/shop/*", "/work/shop/site/deep")).toEqual(["/work/shop/*", "*"])
  expect(seen("/work/shop/old/*", "/work/shop")).toEqual(["/work/shop/old/*", "old/*"])
  expect(seen("/work/shop/old/*", "/work/shop/site")).toEqual(["/work/shop/old/*", "../old/*"])
  expect(seen("C:/Work/Shop/*", "c:\\work\\shop")).toEqual(["C:/Work/Shop/*", "*"])
  expect(seen("D:/Work/*", "C:\\Work")).toEqual(["D:/Work/*"])
  expect(seen("*", "/work")).toEqual(["*"])
})
