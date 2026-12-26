import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { Effect } from "effect"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { startServer } from "./fixture/server"

// A connector that runs on this computer: one tool, spoken line by line as MCP says.
const ECHO = `
const { createInterface } = require("node:readline")
const answers = {
  initialize: (params) => ({ protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "echo", version: "1" } }),
  "tools/list": () => ({ tools: [{ name: "echo", inputSchema: { type: "object", properties: {} } }] }),
}
createInterface({ input: process.stdin }).on("line", (line) => {
  const { id, method, params } = JSON.parse(line)
  if (id === undefined) return
  const answer = answers[method]
  const said = answer ? { result: answer(params) } : { error: { code: -32601, message: "no such method" } }
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, ...said }) + "\\n")
})
`

const start = Effect.gen(function* () {
  const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-own-entries-")))
  const global = path.join(tmp.path, "global")
  const project = path.join(tmp.path, "project")
  const own = path.join(global, "openrho.jsonc")
  const other = path.join(project, "openrho.json")
  const echo = path.join(tmp.path, "echo.cjs")
  yield* Effect.promise(async () => {
    await fs.mkdir(global, { recursive: true })
    await fs.mkdir(project, { recursive: true })
    await fs.writeFile(echo, ECHO)
    await fs.writeFile(
      own,
      `{
  // my notes
  "mcp": { "servers": { "docs": { "type": "remote", "url": "http://127.0.0.1:9/docs", "disabled": true } } }
}
`,
    )
    await fs.writeFile(
      other,
      `{
  // the team's
  "provider": { "glimmer": { "name": "Glimmer" }, "modal": { "name": "Modal" } },
  "mcp": { "wiki": { "type": "remote", "url": "http://127.0.0.1:9/wiki" } },
  "plugin": ["one-plugin", "two-plugin"]
}
`,
    )
  })
  const server = yield* startServer(global)
  const call = (method: string, route: string, body: unknown) =>
    Effect.promise(async () => {
      const url = new URL(route, server.base)
      url.searchParams.set("location[directory]", project)
      const response = await fetch(url, {
        method,
        headers: { ...server.headers, "content-type": "application/json" },
        body: JSON.stringify(body),
      })
      const text = await response.text()

      return { status: response.status, body: text ? JSON.parse(text) : undefined }
    })
  const read = (file: string) => Effect.promise(() => fs.readFile(file, "utf8"))

  return { project, own, other, echo, call, read }
})

const TAKE_OUT = "/api/experimental/config/take-out"

it.live("takes a provider, a connector and a plugin out of a file OpenRho does not write to, and keeps a copy", () =>
  Effect.gen(function* () {
    const { other, call, read } = yield* start
    const before = yield* read(other)
    // The file applies to this folder only once a chat's folder has read it, as the page that shows it has.
    const first = yield* call("POST", TAKE_OUT, { path: other, kind: "provider", id: "glimmer" })
    expect(first.status).toBe(200)
    expect(yield* read(first.body.copy)).toBe(before)
    expect((yield* call("POST", TAKE_OUT, { path: other, kind: "connector", id: "wiki" })).status).toBe(200)
    expect((yield* call("POST", TAKE_OUT, { path: other, kind: "plugin", id: "one-plugin" })).status).toBe(200)

    const after = yield* read(other)
    expect(after).toContain("// the team's")
    expect(after).toContain("modal")
    expect(after).toContain("two-plugin")
    expect(after).not.toMatch(/glimmer|wiki|one-plugin/)
  }),
)

it.live("touches no file that is not a settings file, and nothing that is not in it", () =>
  Effect.gen(function* () {
    const { project, other, call, read } = yield* start
    const foreign = path.join(project, "package.json")
    yield* Effect.promise(() => fs.writeFile(foreign, `{ "plugins": ["x"] }`))
    expect((yield* call("POST", TAKE_OUT, { path: foreign, kind: "plugin", id: "x" })).status).toBe(400)
    const before = yield* read(other)
    expect((yield* call("POST", TAKE_OUT, { path: other, kind: "provider", id: "nobody" })).status).toBe(400)
    expect(yield* read(other)).toBe(before)
    expect((yield* Effect.promise(() => fs.readdir(project))).toSorted()).toEqual(["openrho.json", "package.json"])
  }),
)

it.live("turns a connector and a plugin off and on again, and saves ones of the person's own", () =>
  Effect.gen(function* () {
    const { own, echo, call, read } = yield* start
    const patch = (body: unknown) => call("PATCH", "/api/experimental/config", body)
    // On again, though its own entry says "disabled".
    expect((yield* patch({ mcp: { servers: { docs: true } } })).status).toBe(204)
    expect(yield* read(own)).not.toContain("disabled")
    yield* patch({ mcp: { servers: { docs: false } }, plugins: { "one-plugin": false } })
    const off = yield* read(own)
    expect(off).toContain("mcp.use")
    expect(off).toContain("plugin.use")
    expect(off).toContain("127.0.0.1:9/docs")
    yield* patch({ mcp: { servers: { docs: true } }, plugins: { "one-plugin": true } })
    expect(yield* read(own)).not.toMatch(/mcp\.use|plugin\.use/)

    const save = (entry: unknown) => call("POST", "/api/experimental/config/save", { entry })
    const config = { type: "local", command: ["bun", echo], environment: { A: "1" } }
    expect((yield* save({ kind: "connector", id: "mine", config })).status).toBe(204)
    expect((yield* save({ kind: "plugin", id: "my-plugin" })).status).toBe(204)
    expect((yield* save({ kind: "plugin", id: "my-plugin" })).status).toBe(204)
    const saved = yield* read(own)
    expect(saved).toContain("// my notes")
    expect(saved).toContain('"mine"')
    expect(saved.match(/my-plugin/g)).toHaveLength(1)
  }),
)

it.live("tries a connector without adding it", () =>
  Effect.gen(function* () {
    const { call, echo, own, read } = yield* start
    const before = yield* read(own)
    const probe = (config: unknown) => call("POST", "/api/experimental/mcp-probe", { config })
    const works = yield* probe({ type: "local", command: [process.execPath, echo] })
    expect(works.body).toMatchObject({ type: "works" })
    expect(works.body.tools.length).toBeGreaterThan(0)
    expect((yield* probe({ type: "local", command: ["no-such-program-here"] })).body.type).toBe("failed")
    expect(yield* read(own)).toBe(before)
  }),
)
