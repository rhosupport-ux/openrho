import { expect } from "bun:test"
import { Effect } from "effect"
import { homedir } from "node:os"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { startServer } from "./fixture/server"

it.live("reports the server user's home folder", () =>
  Effect.gen(function* () {
    const tmp = yield* tmpdirScoped("openrho-location-home-")
    const server = yield* startServer(tmp.path)
    const response = yield* Effect.promise(() =>
      fetch(new URL("/api/experimental/location/home", server.base), { headers: server.headers }),
    )

    expect(response.status).toBe(200)
    expect(yield* Effect.promise(() => response.json())).toEqual({ home: process.env.OPENRHO_TEST_HOME ?? homedir() })
  }),
)
