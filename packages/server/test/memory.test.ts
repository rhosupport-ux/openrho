import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { Effect } from "effect"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { MemoryStore } from "../../core/src/rho/memory/store.bun"
import { ServerFetch } from "../src/fetch"

it.live("rewrites what memory keeps of a chat, and refuses what it does not have or an empty note", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-memory-edit-")))
    const global = path.join(tmp.path, "global")
    yield* Effect.promise(() => fs.mkdir(global))
    const handler = yield* ServerFetch.make({
      app: { channel: "dev", version: "test" },
      database: { path: ":memory:" },
      config: { directory: global, claude: false },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    const call = (method: string, route: string, body?: object) =>
      Effect.promise(async () => {
        const url = new URL(route, "http://openrho.local")
        url.searchParams.set("location[directory]", tmp.path)
        const response = await handler(
          new Request(url, {
            method,
            ...(body ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}),
          }),
        )
        return { status: response.status, body: await response.json() }
      })
    const status = yield* call("GET", "/api/experimental/memory")
    const at = Date.now()
    MemoryStore.open(path.dirname(status.body.data.folder)).index({
      id: "one",
      projectKey: "sample",
      project: "/demo/sample",
      topic: "Widget decisions",
      started: at,
      updated: at,
      turns: [{ role: "user", at, text: "Zirconium widget." }],
    })
    const root = "/api/experimental/memory/entry"

    const saved = yield* call("PATCH", `${root}?note=openrho:one`, { text: "Cobalt widget.", seen: at })

    expect(saved.status).toBe(200)
    expect(saved.body.data).toMatchObject({ note: "openrho:one", parts: [{ role: "note", text: "Cobalt widget." }] })
    expect((yield* call("PATCH", `${root}?note=openrho:one`, { text: "  ", seen: at })).status).toBe(404)
    expect((yield* call("PATCH", `${root}?note=openrho:gone`, { text: "words", seen: at })).status).toBe(404)
  }),
)

it.live("turns local memory off and on, and forgets the location's project", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-memory-endpoint-")))
    const global = path.join(tmp.path, "global")
    const project = path.join(tmp.path, "project")
    yield* Effect.promise(() => fs.mkdir(global))
    yield* Effect.promise(() => fs.mkdir(project))
    const handler = yield* ServerFetch.make({
      app: { channel: "dev", version: "test" },
      database: { path: ":memory:" },
      config: { directory: global, claude: false },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    const call = (method: string, route: string, body?: object) =>
      Effect.promise(async () => {
        const url = new URL(route, "http://openrho.local")
        url.searchParams.set("location[directory]", project)
        const response = await handler(
          new Request(url, {
            method,
            ...(body ? { body: JSON.stringify(body), headers: { "content-type": "application/json" } } : {}),
          }),
        )
        return { status: response.status, body: await response.json() }
      })

    const initial = yield* call("GET", "/api/experimental/memory")
    expect(initial.status).toBe(200)
    expect(initial.body.data).toMatchObject({ enabled: true, rules: expect.stringMatching(/memory[/\\]RULES\.md$/) })
    const folder = (yield* Effect.promise(() => fs.stat(initial.body.data.folder))).mode & 0o777
    if (process.platform !== "win32") expect(folder).toBe(0o700)

    expect((yield* call("PATCH", "/api/experimental/memory", { enabled: false })).body.data.enabled).toBe(false)
    expect((yield* call("GET", "/api/experimental/memory")).body.data.enabled).toBe(false)
    expect((yield* call("PATCH", "/api/experimental/memory", { enabled: true })).body.data.enabled).toBe(true)

    const forgot = yield* call("DELETE", "/api/experimental/memory/project")
    expect(forgot.status).toBe(200)
    expect(forgot.body).toMatchObject({
      location: expect.objectContaining({ directory: project }),
      data: { erased: 0 },
    })

    const notes = path.join(tmp.path, "Shop notes")
    yield* Effect.promise(() => fs.mkdir(notes))
    yield* Effect.promise(() => fs.writeFile(path.join(notes, "delivery.md"), "Drivers start at nine."))
    const root = "/api/experimental/memory"
    const refused = yield* call("POST", `${root}/folder`, { path: path.join(tmp.path, "gone") })
    expect(refused).toMatchObject({ status: 400, body: { kind: "missing" } })
    expect(yield* call("POST", `${root}/folder`, { path: path.parse(tmp.path).root })).toMatchObject({
      status: 400,
      body: { kind: "too_big" },
    })
    const added = yield* call("POST", `${root}/folder`, { path: notes })
    expect(added).toMatchObject({ status: 200, body: { data: [{ name: "Shop notes", repo: false }] } })
    const place = added.body.data[0].path
    const ready = yield* call("GET", `${root}/folder`).pipe(
      Effect.delay("50 millis"),
      Effect.repeat({ until: (result) => result.body.data[0].state !== "reading", times: 400 }),
    )
    expect(ready.body.data).toMatchObject([{ state: "ready", files: 1, done: 1 }])
    const found = (yield* call("GET", `${root}/search?query=drivers`)).body.data
    expect(found).toMatchObject([
      { kind: "file", title: "delivery.md", project: "Shop notes", excerpt: "<<Drivers>> start at nine." },
    ])
    const entry = `${root}/entry?note=${encodeURIComponent(found[0].note)}`
    expect((yield* call("GET", entry)).body.data).toMatchObject({ path: path.join(place, "delivery.md") })
    expect((yield* call("DELETE", entry)).body.data).toEqual({ erased: 1 })
    expect((yield* call("GET", entry)).status).toBe(404)
    expect((yield* call("GET", `${root}/search?query=drivers`)).body.data).toEqual([])

    // A chat that is deleted leaves memory with it.
    const session = (yield* call("POST", "/api/session", {})).body.data
    const store = MemoryStore.open(path.dirname(initial.body.data.folder))
    store.index({
      id: session.id,
      projectKey: "sample",
      project,
      topic: "Price list",
      started: Date.now(),
      updated: Date.now(),
      turns: [{ role: "user", at: Date.now(), text: "Delivery is free over forty." }],
    })
    const chats = call("GET", `${root}/search?query=forty`)
    expect((yield* chats).body.data).toMatchObject([{ kind: "chat", title: "Price list", project }])
    yield* Effect.promise(() =>
      handler(new Request(`http://openrho.local/api/session/${session.id}`, { method: "DELETE" })),
    )
    const after = yield* chats.pipe(
      Effect.delay("20 millis"),
      Effect.repeat({ until: (result) => result.body.data.length === 0, times: 100 }),
    )
    expect(after.body.data).toEqual([])
    expect((yield* call("DELETE", `${root}/folder?path=${encodeURIComponent(place)}`)).body.data).toEqual([])
    expect((yield* call("DELETE", root)).body.data).toMatchObject({ enabled: true })
  }),
)
