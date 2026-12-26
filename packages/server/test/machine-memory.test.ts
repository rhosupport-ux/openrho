import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { Effect } from "effect"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

/** Reads this computer's memory from a server of its own, so nothing of the person's own Rho is touched. */
const read = Effect.gen(function* () {
  const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-machine-memory-")))
  const global = path.join(tmp.path, "global")
  const project = path.join(tmp.path, "project")
  yield* Effect.promise(() => fs.mkdir(global))
  yield* Effect.promise(() => fs.mkdir(project))
  // A program of a chat that another engine on this computer holds: it carries that chat's name like any of ours.
  yield* Effect.acquireRelease(
    Effect.sync(() => Bun.spawn(["sleep", "60"], { env: { OPENRHO_SESSION_ID: "ses_00000000000000000000000000" } })),
    (program) => Effect.sync(() => program.kill()),
  )
  const handler = yield* ServerFetch.make({
    app: { channel: "latest", version: "test" },
    database: { path: ":memory:" },
    config: { directory: global, claude: false },
    fs: { filewatcher: false },
    models: { fetch: false },
  })
  const response = yield* Effect.promise(() =>
    handler(new Request(new URL("/api/experimental/machine-memory", "http://openrho.local"))),
  )
  return { status: response.status, body: yield* Effect.promise(() => response.json()) }
})

it.live("says how much memory this computer has and how much of it is left", () =>
  Effect.gen(function* () {
    const { status, body } = yield* read
    expect(status).toBe(200)
    expect(body.total).toBeGreaterThan(0)
    expect(body.available).toBeGreaterThanOrEqual(0)
    expect(body.available).toBeLessThanOrEqual(body.total)
    // Nothing runs in a fresh server, and no program of this test belongs to a chat.
    expect(body.working).toBe(0)
    expect(body.chats).toEqual([])
  }),
)
