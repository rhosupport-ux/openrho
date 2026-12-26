import { expect } from "bun:test"
import { Effect } from "effect"
import path from "node:path"
import { it } from "../../core/test/lib/effect"
import { startServer } from "./fixture/server"

const projects = (base: string, headers: Record<string, string>) =>
  Effect.promise(() =>
    fetch(new URL("/api/project", base), { headers })
      .then((response) => response.json())
      .then((list: Array<{ canonical: string }>) => list.map((project) => project.canonical)),
  )

it.live("a Chat chat's own folder is not a project", () =>
  Effect.gen(function* () {
    const home = process.env.OPENRHO_TEST_HOME!
    const directory = path.join(home, "OpenRho", "Chats", "2026-12-24-abcdef12")
    const server = yield* startServer(home)

    const created = yield* Effect.promise(() =>
      fetch(new URL("/api/session", server.base), {
        method: "POST",
        headers: { ...server.headers, "content-type": "application/json" },
        body: JSON.stringify({ agent: "chat", location: { directory } }),
      }),
    )
    expect(created.status).toBe(200)
    expect(yield* projects(server.base, server.headers)).not.toContain(directory)

    // Reading the chat's location must not record it either: the app does this for every chat it lists.
    const location = new URL("/api/location", server.base)
    location.searchParams.set("location[directory]", directory)
    const read = yield* Effect.promise(() => fetch(location, { headers: server.headers }))
    expect(read.status).toBe(200)
    expect(yield* projects(server.base, server.headers)).not.toContain(directory)
  }),
)
