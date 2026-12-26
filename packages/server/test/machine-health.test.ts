import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { Effect } from "effect"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

it.live("the server's own description says how the computer it runs on is doing", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-machine-health-")))
    const global = path.join(tmp.path, "global")
    yield* Effect.promise(() => fs.mkdir(global))
    const handler = yield* ServerFetch.make({
      app: { channel: "latest", version: "test" },
      database: { path: ":memory:" },
      config: { directory: global, claude: false },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    const response = yield* Effect.promise(() => handler(new Request(new URL("/api/info", "http://openrho.local"))))
    expect(response.status).toBe(200)
    const { health } = yield* Effect.promise(() => response.json())
    expect(health.cpu.cores).toBeGreaterThan(0)
    expect(health.memory.total).toBeGreaterThan(0)
    expect(health.memory.free).toBeLessThanOrEqual(health.memory.total)
    expect(health.disk.total).toBeGreaterThan(0)
    expect(health.disk.free).toBeLessThanOrEqual(health.disk.total)
  }),
)
