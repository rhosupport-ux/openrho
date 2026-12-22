import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { Effect } from "effect"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

it.live("turns local memory off and on, and forgets the location's project", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("opencode-memory-endpoint-")))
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
        const url = new URL(route, "http://opencode.local")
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
  }),
)
