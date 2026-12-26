import { expect } from "bun:test"
import path from "node:path"
import { Effect } from "effect"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { startServer } from "./fixture/server"

it.live("routes MCP server names longer than 100 characters to their handler (#53401)", () =>
  Effect.gen(function* () {
    const tmp = yield* tmpdirScoped("openrho-mcp-route-")
    const server = yield* startServer(tmp.path)
    const name = `t3-code-${"a".repeat(150)}`
    const url = new URL(`/api/experimental/mcp/${name}`, server.base)
    url.searchParams.set("location[directory]", tmp.path)

    const response = yield* Effect.promise(() => fetch(url, { method: "DELETE", headers: server.headers }))

    expect(response.status).toBe(404)
    expect(yield* Effect.promise(() => response.text())).toContain(name)
  }),
)

it.live("refuses to turn a connector on for a session that does not exist", () =>
  Effect.gen(function* () {
    const tmp = yield* tmpdirScoped("openrho-chat-set-")
    const server = yield* startServer(tmp.path)
    const url = new URL("/api/experimental/chat-connectors", server.base)
    url.searchParams.set("location[directory]", tmp.path)

    const response = yield* Effect.promise(() =>
      fetch(url, {
        method: "POST",
        headers: { ...server.headers, "content-type": "application/json" },
        body: JSON.stringify({ sessionID: "ses_doesnotexist", server: "rhobear", on: true }),
      }),
    )

    expect(response.status).toBe(404)
    // Only the handler names the session it could not find; a missing route answers with no such body.
    expect(yield* Effect.promise(() => response.text())).toContain("ses_doesnotexist")
  }),
)

it.live("turns a connector on for a chat, and refuses a Code session", () =>
  Effect.gen(function* () {
    const tmp = yield* tmpdirScoped("openrho-chat-set-")
    const server = yield* startServer(tmp.path)
    const create = (agent: string) =>
      Effect.promise(() =>
        fetch(new URL("/api/session", server.base), {
          method: "POST",
          headers: { ...server.headers, "content-type": "application/json" },
          body: JSON.stringify({ agent }),
        }).then((response) => response.json()),
      )
    const chat = yield* create("chat")
    const code = yield* create("build")
    const url = new URL("/api/experimental/chat-connectors", server.base)
    url.searchParams.set("location[directory]", tmp.path)
    const turnOn = (sessionID: string) =>
      Effect.promise(() =>
        fetch(url, {
          method: "POST",
          headers: { ...server.headers, "content-type": "application/json" },
          body: JSON.stringify({ sessionID, server: "rhobear", on: true }),
        }),
      )

    expect((yield* turnOn(chat.data.id)).status).toBe(204)
    expect((yield* turnOn(code.data.id)).status).toBe(404)
  }),
)

it.live("refuses an MCP App's call of a tool its server does not offer it", () =>
  Effect.gen(function* () {
    const tmp = yield* tmpdirScoped("openrho-mcp-app-route-")
    const server = yield* startServer(tmp.path)
    const url = new URL("/api/experimental/mcp/charts/app/call", server.base)
    url.searchParams.set("location[directory]", tmp.path)

    const response = yield* Effect.promise(() =>
      fetch(url, {
        method: "POST",
        headers: { ...server.headers, "content-type": "application/json" },
        body: JSON.stringify({ sessionID: "ses_app", name: "refresh" }),
      }),
    )

    expect(response.status).toBe(403)
    expect(yield* Effect.promise(() => response.json())).toMatchObject({ _tag: "ForbiddenError" })
  }),
)

it.live("keeps what a connector may do, and says it in the list and to every window", () =>
  Effect.gen(function* () {
    const tmp = yield* tmpdirScoped("openrho-mcp-may-route-")
    const file = path.join(tmp.path, "openrho.jsonc")
    yield* Effect.promise(() =>
      Bun.write(
        file,
        `{
  // my notes
  "mcp": { "servers": { "mail": { "type": "remote", "url": "http://127.0.0.1:9/mail", "disabled": true } } }
}
`,
      ),
    )
    const server = yield* startServer(tmp.path)
    const headers = { ...server.headers, "content-type": "application/json" }

    const at = (route: string) => {
      const url = new URL(route, server.base)
      url.searchParams.set("location[directory]", tmp.path)

      return url
    }

    const put = (name: string, may: string) =>
      Effect.promise(() =>
        fetch(at(`/api/experimental/mcp/${name}/may`), { method: "PUT", headers, body: JSON.stringify({ may }) }),
      )

    const may = Effect.promise(async () => {
      const response = await fetch(at("/api/mcp"), { headers })
      const list = (await response.json()) as { data: { name: string; may?: string }[] }

      return list.data.find((item) => item.name === "mail")?.may
    })

    // The folder's settings are read behind its first answer.
    expect(yield* may.pipe(Effect.repeat({ until: (now) => now !== undefined }))).toBe("reads")

    for (const choice of ["never", "allow", "ask"]) {
      expect((yield* put("mail", choice)).status).toBe(204)
      expect(yield* may).toBe(choice)
    }

    expect((yield* put("gone", "never")).status).toBe(404)
    expect((yield* put("mail", "reads")).status).toBe(400)
    expect(yield* Effect.promise(() => Bun.file(file).text())).toContain("// my notes")
  }),
)
