import { expect } from "bun:test"
import { Effect } from "effect"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

it.live("reads a chat without loading its folder", () =>
  Effect.gen(function* () {
    const config = yield* tmpdirScoped()
    const handler = yield* ServerFetch.make({
      app: { version: "test" },
      database: { path: ":memory:" },
      config: { directory: config.path, project: false },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    const request = (path: string, body?: unknown) =>
      Effect.promise(async () => {
        const response = await handler(
          new Request(`http://openrho.local${path}`, {
            method: body === undefined ? "GET" : "POST",
            // The app always says it can fetch media itself.
            headers: { "content-type": "application/json", "x-opencode-capabilities": "experimental-media-uri" },
            body: body === undefined ? undefined : JSON.stringify(body),
          }),
        )
        return { status: response.status, body: await response.json() }
      })
    const directory = yield* tmpdirScoped()
    const created = yield* request("/api/session", { location: { directory: directory.path } })
    const sessionID = (created.body as { data: { id: string } }).data.id

    for (const read of ["message?limit=40&order=desc", "permission", "form", "inbox"]) {
      const response = yield* request(`/api/session/${sessionID}/${read}`)
      expect({ read, status: response.status, body: response.body }).toMatchObject({
        read,
        status: 200,
        body: { data: [] },
      })
      expect({ read, loaded: (yield* request("/api/debug/location")).body }).toEqual({ read, loaded: [] })
    }
  }).pipe(Effect.scoped),
)
