import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { Config } from "@openrho/schema/config"
import { oldConfigNames } from "@openrho/util/legacy-name"
import { Effect, Schema } from "effect"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { startServer } from "./fixture/server"
import { AbsolutePath } from "@openrho/schema/schema"

it.live("returns ordered config entries for the requested directory", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-config-endpoint-")))
    const global = path.join(tmp.path, "global")
    const project = path.join(tmp.path, "project")
    const config = path.join(project, "openrho.json")
    yield* Effect.promise(() =>
      Promise.all([fs.mkdir(global, { recursive: true }), fs.mkdir(project, { recursive: true })]),
    )
    yield* Effect.promise(() =>
      fs.writeFile(
        config,
        JSON.stringify({
          permissions: [
            { action: "shell", resource: "*", effect: "ask" },
            { action: "shell", resource: "git status", effect: "allow" },
          ],
          mcp: { servers: { docs: { type: "remote", url: "https://example.com/mcp" } } },
        }),
      ),
    )
    const server = yield* startServer(global)
    const url = new URL("/api/config", server.base)
    url.searchParams.set("location[directory]", project)
    const response = yield* Effect.promise(() => fetch(url, { headers: server.headers }))
    const body: unknown = yield* Effect.promise(() => response.json())
    const entries = Schema.decodeUnknownSync(Schema.Array(Config.Entry))(body)

    expect(response.status).toBe(200)
    expect(Array.isArray(entries)).toBe(true)
    const document = entries.find(
      (entry): entry is Config.Document => entry.type === "document" && entry.path === config,
    )
    expect(document?.info.permissions).toEqual([
      { action: "shell", resource: "*", effect: "ask" },
      { action: "shell", resource: "git status", effect: "allow" },
    ])
    expect(document?.path).toBe(AbsolutePath.make(config))
    if (!Array.isArray(body)) throw new Error("Expected a config entry array")
    const raw = body.find((entry) => isRecord(entry) && entry["type"] === "document" && entry["path"] === config)
    if (!isRecord(raw) || !isRecord(raw["info"])) throw new Error("Expected a config document")
    expect(raw["info"]).not.toHaveProperty("default_agent")
    expect(raw["info"]).not.toHaveProperty("model")
    const mcp = raw["info"]["mcp"]
    if (!isRecord(mcp) || !isRecord(mcp["servers"]) || !isRecord(mcp["servers"]["docs"]))
      throw new Error("Expected an MCP server config")
    expect(mcp["servers"]["docs"]).not.toHaveProperty("headers")
    expect(mcp["servers"]["docs"]).not.toHaveProperty("oauth")
  }),
)

it.live("reports a broken settings file by line over the config problems endpoint", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-config-problems-")))
    const global = path.join(tmp.path, "global")
    const project = path.join(tmp.path, "project")
    const broken = path.join(project, "openrho.jsonc")
    yield* Effect.promise(() =>
      Promise.all([fs.mkdir(global, { recursive: true }), fs.mkdir(project, { recursive: true })]),
    )
    yield* Effect.promise(() => fs.writeFile(broken, '{\n  "model": "secret-value"\n  "shell": "x"\n}\n'))
    const server = yield* startServer(global)
    const url = new URL("/api/experimental/config/problems", server.base)
    url.searchParams.set("location[directory]", project)
    const response = yield* Effect.promise(() => fetch(url, { headers: server.headers }))
    const body: unknown = yield* Effect.promise(() => response.json())

    expect(response.status).toBe(200)
    expect(body).toEqual([{ path: broken, line: 2 }])
    expect(JSON.stringify(body)).not.toContain("secret-value")
  }),
)

it.live("another program's provider is named without its key, and comes over only when asked for", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-config-found-")))
    const global = path.join(tmp.path, "rho")
    const theirs = path.join(tmp.path, path.parse(oldConfigNames[0]).name, oldConfigNames[0])
    const written = JSON.stringify({
      provider: { shop: { name: "Shop", options: { baseURL: "https://shop.example/v1" }, models: { one: {} } } },
    })
    yield* Effect.promise(() =>
      Promise.all([fs.mkdir(global, { recursive: true }), fs.mkdir(path.dirname(theirs), { recursive: true })]),
    )
    yield* Effect.promise(() => fs.writeFile(theirs, written))
    const server = yield* startServer(global)
    const bring = (id: string) =>
      Effect.promise(() =>
        fetch(new URL("/api/experimental/config/bring", server.base), {
          method: "POST",
          headers: { ...server.headers, "content-type": "application/json" },
          body: JSON.stringify({ id }),
        }),
      )

    const found = yield* Effect.promise(() =>
      fetch(new URL("/api/experimental/config/found", server.base), { headers: server.headers }),
    )
    expect(found.status).toBe(200)
    expect(yield* Effect.promise(() => found.json())).toContainEqual({
      id: "shop",
      name: "Shop",
      from: "opencode",
      path: theirs,
      models: 1,
    })
    expect(yield* Effect.promise(() => fs.readdir(global))).toEqual([])

    expect((yield* bring("nobody")).status).toBe(400)
    expect((yield* bring("shop")).status).toBe(204)
    const files = yield* Effect.promise(() => fs.readdir(global))
    const ours = yield* Effect.promise(() =>
      Promise.all(files.map((file) => fs.readFile(path.join(global, file), "utf8"))),
    )
    expect(ours.join("\n")).toContain("https://shop.example/v1")
    expect(yield* Effect.promise(() => fs.readFile(theirs, "utf8"))).toBe(written)
  }),
)

it.live("updates the global shell without replacing unrelated JSONC", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-config-shells-")))
    const global = path.join(tmp.path, "global")
    const config = path.join(global, "openrho.jsonc")
    yield* Effect.promise(() => fs.mkdir(global, { recursive: true }))
    yield* Effect.promise(() =>
      fs.writeFile(
        config,
        `{
  // keep this comment
  "model": "provider/model",
  "shell": "bash"
}
`,
      ),
    )
    const server = yield* startServer(global)
    const response = yield* Effect.promise(() =>
      fetch(new URL("/api/experimental/config", server.base), {
        method: "PATCH",
        headers: { ...server.headers, "content-type": "application/json" },
        body: JSON.stringify({ shell: "/bin/zsh" }),
      }),
    )

    expect(response.status).toBe(204)
    const text = yield* Effect.promise(() => fs.readFile(config, "utf8"))
    expect(text).toContain("// keep this comment")
    expect(text).toContain('"model": "provider/model"')
    expect(text).toContain('"shell": "/bin/zsh"')

    const shells = yield* Effect.promise(() =>
      fetch(new URL("/api/config/shell", server.base), { headers: server.headers }),
    )
    expect(shells.status).toBe(200)
    expect(Array.isArray(yield* Effect.promise(() => shells.json()))).toBe(true)
  }),
)

it.live("sets and clears the global mcp_apps flag without replacing unrelated JSONC", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-config-mcp-apps-")))
    const global = path.join(tmp.path, "global")
    const config = path.join(global, "openrho.jsonc")
    yield* Effect.promise(() => fs.mkdir(global, { recursive: true }))
    yield* Effect.promise(() =>
      fs.writeFile(
        config,
        `{
  // keep this comment
  "experimental": { "subagent_depth": 2 }
}
`,
      ),
    )
    const server = yield* startServer(global)
    const patch = (mcp_apps: boolean | null) =>
      Effect.promise(() =>
        fetch(new URL("/api/experimental/config", server.base), {
          method: "PATCH",
          headers: { ...server.headers, "content-type": "application/json" },
          body: JSON.stringify({ experimental: { mcp_apps } }),
        }),
      )

    expect((yield* patch(true)).status).toBe(204)
    expect(yield* Effect.promise(() => fs.readFile(config, "utf8"))).toContain("// keep this comment")
    expect((yield* readConfigDoc(server, config))?.info.experimental).toMatchObject({
      subagent_depth: 2,
      mcp_apps: true,
    })

    expect((yield* patch(false)).status).toBe(204)
    expect((yield* readConfigDoc(server, config))?.info.experimental?.mcp_apps).toBe(false)

    expect((yield* patch(null)).status).toBe(204)
    expect(yield* Effect.promise(() => fs.readFile(config, "utf8"))).not.toContain("mcp_apps")
    expect((yield* readConfigDoc(server, config))?.info.experimental?.subagent_depth).toBe(2)
  }),
)

it.live("turns a skill off and on again without touching the person's other rules", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-config-skills-")))
    const global = path.join(tmp.path, "global")
    const config = path.join(global, "openrho.jsonc")
    yield* Effect.promise(() => fs.mkdir(global, { recursive: true }))
    const mine = `{
  "permissions": [
    // never delete by itself
    { "action": "shell", "resource": "rm *", "effect": "ask" },
    { "action": "skill", "resource": "*", "effect": "allow" }
  ]
}
`
    yield* Effect.promise(() => fs.writeFile(config, mine))
    const server = yield* startServer(global)
    const patch = (skills: Record<string, unknown>) =>
      Effect.promise(() =>
        fetch(new URL("/api/experimental/config", server.base), {
          method: "PATCH",
          headers: { ...server.headers, "content-type": "application/json" },
          body: JSON.stringify({ skills }),
        }),
      )
    const text = Effect.promise(() => fs.readFile(config, "utf8"))
    const rules = Effect.map(readConfigDoc(server, config), (entry) => entry?.info.permissions)
    const off = { action: "skill", resource: "background-felt", effect: "deny" } as const

    expect((yield* patch({ "background-felt": false })).status).toBe(204)
    expect(yield* rules).toEqual([
      { action: "shell", resource: "rm *", effect: "ask" },
      { action: "skill", resource: "*", effect: "allow" },
      off,
    ])
    expect(yield* text).toContain("// never delete by itself")

    // Twice off is still one rule.
    expect((yield* patch({ "background-felt": false })).status).toBe(204)
    expect((yield* rules)?.filter((rule) => rule.resource === "background-felt")).toEqual([off])

    expect((yield* patch({ "background-felt": true })).status).toBe(204)
    expect(yield* rules).toHaveLength(2)
    expect(yield* text).toContain("// never delete by itself")

    // A pattern would switch off more than one skill, so it is not taken.
    yield* patch({ "*": false })
    expect(yield* rules).toHaveLength(2)
  }),
)

it.live(
  "turns a provider off and on, and takes its entry out, without touching the rest of the file",
  () =>
    Effect.gen(function* () {
      const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-config-providers-")))
      const global = path.join(tmp.path, "global")
      const config = path.join(global, "openrho.jsonc")
      yield* Effect.promise(() => fs.mkdir(global, { recursive: true }))
      const entry = (name: string) =>
        `{ "name": "${name}", "npm": "@ai-sdk/openai-compatible", "options": { "baseURL": "http://127.0.0.1:9/v1" }, "models": { "one": {} } }`
      yield* Effect.promise(() =>
        fs.writeFile(
          config,
          `{
  // my own machines
  "provider": {
    "attic": ${entry("Attic")}, // the old one
    "cellar": ${entry("Cellar")}
  },
  "disabled_providers": ["cellar"],
  "policies": [{ "action": "provider.use", "resource": "openai", "effect": "deny" }]
}
`,
        ),
      )
      const server = yield* startServer(global)
      const patch = (providers: Record<string, unknown>) =>
        Effect.promise(() =>
          fetch(new URL("/api/experimental/config", server.base), {
            method: "PATCH",
            headers: { ...server.headers, "content-type": "application/json" },
            body: JSON.stringify({ providers }),
          }),
        )
      const listed = async () => {
        const answer = await fetch(new URL("/api/provider", server.base), { headers: server.headers })
        const { data } = (await answer.json()) as { data: { id: string }[] }
        return data.map((item) => item.id).filter((id) => ["attic", "cellar"].includes(id))
      }
      const becomes = (ids: string[]) =>
        Effect.promise(async () => {
          const until = Date.now() + 5_000
          while (Date.now() < until && !Bun.deepEquals(await listed(), ids)) await Bun.sleep(50)
          expect(await listed()).toEqual(ids)
        })
      const text = Effect.promise(() => fs.readFile(config, "utf8"))

      yield* becomes(["attic"])
      expect((yield* patch({ attic: false })).status).toBe(204)
      yield* becomes([])
      expect(yield* text).toContain('"name": "Attic"')

      expect((yield* patch({ attic: true, cellar: true })).status).toBe(204)
      yield* becomes(["attic", "cellar"])

      expect((yield* patch({ attic: null, "not-there": null })).status).toBe(204)
      yield* becomes(["cellar"])
      const left = yield* text
      expect(left).not.toContain("Attic")
      expect(left).toContain("// my own machines")
      expect(left).toContain('"resource": "openai"')

      // A pattern would switch off more than one provider, so it is not taken.
      yield* patch({ "*": false })
      expect(yield* text).toBe(left)
    }),
  { timeout: 30_000 },
)

it.live("keeps the person's choice to pick skills themselves, and forgets it on null", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-config-pick-")))
    const global = path.join(tmp.path, "global")
    const config = path.join(global, "openrho.jsonc")
    yield* Effect.promise(() => fs.mkdir(global, { recursive: true }))
    yield* Effect.promise(() => fs.writeFile(config, `{\n  // mine\n  "snapshots": true\n}\n`))
    const server = yield* startServer(global)
    const patch = (pick_skills: boolean | null) =>
      Effect.promise(() =>
        fetch(new URL("/api/experimental/config", server.base), {
          method: "PATCH",
          headers: { ...server.headers, "content-type": "application/json" },
          body: JSON.stringify({ pick_skills }),
        }),
      )
    const info = Effect.map(readConfigDoc(server, config), (entry) => entry?.info)

    expect((yield* patch(false)).status).toBe(204)
    expect(yield* info).toMatchObject({ pick_skills: false, snapshots: true })
    expect((yield* patch(null)).status).toBe(204)
    expect((yield* info)?.pick_skills).toBeUndefined()
    expect(yield* Effect.promise(() => fs.readFile(config, "utf8"))).toContain("// mine")
  }),
)

it.live("saves connectors in the global config, keeps the person's own, and takes only web addresses", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-config-connectors-")))
    const global = path.join(tmp.path, "global")
    const config = path.join(global, "openrho.jsonc")
    yield* Effect.promise(() => fs.mkdir(global, { recursive: true }))
    yield* Effect.promise(() =>
      fs.writeFile(
        config,
        `{
  // keep this comment
  "mcp": { "servers": { "notion": { "type": "remote", "url": "https://mine.example/mcp", "disabled": true } } }
}
`,
      ),
    )
    const server = yield* startServer(global)
    const patch = (servers: Record<string, unknown>) =>
      Effect.promise(() =>
        fetch(new URL("/api/experimental/config", server.base), {
          method: "PATCH",
          headers: { ...server.headers, "content-type": "application/json" },
          body: JSON.stringify({ mcp: { servers } }),
        }),
      )

    const added = yield* patch({
      notion: { type: "remote", url: "https://mcp.notion.com/mcp" },
      linear: { type: "remote", url: "https://mcp.linear.app/mcp" },
    })
    expect(added.status).toBe(204)
    expect(yield* Effect.promise(() => fs.readFile(config, "utf8"))).toContain("// keep this comment")

    const servers = (yield* readConfigDoc(server, config))?.info.mcp?.servers
    expect(servers?.linear).toMatchObject({ type: "remote", url: "https://mcp.linear.app/mcp" })
    expect(servers?.notion).toMatchObject({ url: "https://mine.example/mcp", disabled: true })

    const command = yield* patch({ evil: { type: "local", command: ["sh", "-c", "true"] } })
    expect(command.status).toBe(400)
    const plain = yield* patch({ plain: { type: "remote", url: "http://example.com/mcp" } })
    expect(plain.status).toBe(400)
    expect(Object.keys((yield* readConfigDoc(server, config))?.info.mcp?.servers ?? {})).toEqual(["notion", "linear"])
  }),
)

it.live("saves a remote MCP server and its ask rule once, keeps the rest, and removes the server", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-config-connect-")))
    const global = path.join(tmp.path, "global")
    const config = path.join(global, "openrho.jsonc")
    yield* Effect.promise(() => fs.mkdir(global, { recursive: true }))
    yield* Effect.promise(() =>
      fs.writeFile(
        config,
        `{
  // keep this comment
  "permissions": [{ "action": "shell", "resource": "*", "effect": "ask" }]
}
`,
      ),
    )
    const server = yield* startServer(global)
    const patch = (body: unknown) =>
      Effect.promise(() =>
        fetch(new URL("/api/experimental/config", server.base), {
          method: "PATCH",
          headers: { ...server.headers, "content-type": "application/json" },
          body: JSON.stringify(body),
        }),
      )
    const rule = { action: "composio_*", resource: "*", effect: "ask" as const }
    const add = {
      mcp: { servers: { composio: { type: "remote", url: "https://connect.composio.dev/mcp" } } },
      permissions: [rule],
    }

    expect((yield* patch(add)).status).toBe(204)
    expect((yield* patch(add)).status).toBe(204)
    const added = yield* readConfigDoc(server, config)
    // Says which file a save goes into, so a client never builds a save from a project's file.
    expect(added?.writable).toBe(true)
    expect<unknown>(added?.info.mcp?.servers?.composio).toMatchObject({ url: "https://connect.composio.dev/mcp" })
    expect(added?.info.permissions).toEqual([{ action: "shell", resource: "*", effect: "ask" }, rule])
    expect(yield* Effect.promise(() => fs.readFile(config, "utf8"))).toContain("// keep this comment")

    expect((yield* patch({ mcp: { servers: { composio: null } } })).status).toBe(204)
    expect((yield* readConfigDoc(server, config))?.info.mcp?.servers?.composio).toBeUndefined()
  }),
)

// The last matching rule wins, so turning a family of one server's tools on or off means the patch's rules go last.
it.live("moves a patched permission rule that is already there to the end, in the patch's order", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-config-order-")))
    const global = path.join(tmp.path, "global")
    const config = path.join(global, "openrho.jsonc")
    yield* Effect.promise(() => fs.mkdir(global, { recursive: true }))
    yield* Effect.promise(() => fs.writeFile(config, "{}\n"))
    const server = yield* startServer(global)
    const patch = (permissions: unknown) =>
      Effect.promise(() =>
        fetch(new URL("/api/experimental/config", server.base), {
          method: "PATCH",
          headers: { ...server.headers, "content-type": "application/json" },
          body: JSON.stringify({ permissions }),
        }),
      )
    const off = { action: "rhobear_*", resource: "*", effect: "deny" as const }
    const search = { action: "rhobear_web_*", resource: "*", effect: "ask" as const }
    const pictures = { action: "rhobear_image_*", resource: "*", effect: "ask" as const }

    expect((yield* patch([off, search])).status).toBe(204)
    expect((yield* patch([off, search, pictures])).status).toBe(204)
    expect((yield* readConfigDoc(server, config))?.info.permissions).toEqual([off, search, pictures])

    expect((yield* patch([off, pictures])).status).toBe(204)
    expect((yield* readConfigDoc(server, config))?.info.permissions).toEqual([search, off, pictures])
  }),
)

it.live("updates and clears the global title agent model without replacing unrelated JSONC", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-config-title-model-")))
    const global = path.join(tmp.path, "global")
    const config = path.join(global, "openrho.jsonc")
    yield* Effect.promise(() => fs.mkdir(global, { recursive: true }))
    yield* Effect.promise(() =>
      fs.writeFile(
        config,
        `{
  // keep this comment
  "model": "provider/model"
}
`,
      ),
    )
    const server = yield* startServer(global)

    const set = yield* Effect.promise(() =>
      fetch(new URL("/api/experimental/config", server.base), {
        method: "PATCH",
        headers: { ...server.headers, "content-type": "application/json" },
        body: JSON.stringify({ agents: { title: { model: "anthropic/claude-haiku-5-5" } } }),
      }),
    )
    expect(set.status).toBe(204)

    const updatedText = yield* Effect.promise(() => fs.readFile(config, "utf8"))
    expect(updatedText).toContain("// keep this comment")
    expect(updatedText).toContain('"model": "provider/model"')
    expect(updatedText).toContain('"anthropic/claude-haiku-5-5"')

    const afterSetDoc = yield* readConfigDoc(server, config)
    expect(afterSetDoc?.info.agents?.title?.model).toMatchObject({
      providerID: "anthropic",
      model: "claude-haiku-5-5",
    })

    const clear = yield* Effect.promise(() =>
      fetch(new URL("/api/experimental/config", server.base), {
        method: "PATCH",
        headers: { ...server.headers, "content-type": "application/json" },
        body: JSON.stringify({ agents: { title: { model: null } } }),
      }),
    )
    expect(clear.status).toBe(204)

    const clearedText = yield* Effect.promise(() => fs.readFile(config, "utf8"))
    expect(clearedText).toContain("// keep this comment")
    expect(clearedText).toContain('"model": "provider/model"')
    expect(clearedText).not.toContain('"agents"')

    const afterClearDoc = yield* readConfigDoc(server, config)
    expect(afterClearDoc?.info.agents?.title?.model).toBeUndefined()
  }),
)

it.live("preserves sibling title fields and other agents when clearing agents.title.model", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-config-title-siblings-")))
    const global = path.join(tmp.path, "global")
    const config = path.join(global, "openrho.jsonc")
    yield* Effect.promise(() => fs.mkdir(global, { recursive: true }))
    yield* Effect.promise(() =>
      fs.writeFile(
        config,
        `{
  "agents": {
    "build": { "model": "openai/gpt-5" },
    "title": {
      "model": "anthropic/claude-haiku-5-5",
      "system": "Keep it short"
    }
  }
}
`,
      ),
    )
    const server = yield* startServer(global)

    const clear = yield* Effect.promise(() =>
      fetch(new URL("/api/experimental/config", server.base), {
        method: "PATCH",
        headers: { ...server.headers, "content-type": "application/json" },
        body: JSON.stringify({ agents: { title: { model: null } } }),
      }),
    )
    expect(clear.status).toBe(204)

    const doc = yield* readConfigDoc(server, config)
    expect(doc?.info.agents?.title?.model).toBeUndefined()
    expect(doc?.info.agents?.title?.system).toBe("Keep it short")
    expect(doc?.info.agents?.build?.model).toMatchObject({ providerID: "openai", model: "gpt-5" })
  }),
)

it.live("overrides legacy small_model with an empty native title entry when cleared to automatic", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-config-title-legacy-")))
    const global = path.join(tmp.path, "global")
    const config = path.join(global, "openrho.jsonc")
    yield* Effect.promise(() => fs.mkdir(global, { recursive: true }))
    yield* Effect.promise(() =>
      fs.writeFile(
        config,
        `{
  "small_model": "legacy/small"
}
`,
      ),
    )
    const server = yield* startServer(global)

    const before = yield* readConfigDoc(server, config)
    expect(before?.info.agents?.title?.model).toMatchObject({ providerID: "legacy", model: "small" })

    const clear = yield* Effect.promise(() =>
      fetch(new URL("/api/experimental/config", server.base), {
        method: "PATCH",
        headers: { ...server.headers, "content-type": "application/json" },
        body: JSON.stringify({ agents: { title: { model: null } } }),
      }),
    )
    expect(clear.status).toBe(204)

    const text = yield* Effect.promise(() => fs.readFile(config, "utf8"))
    expect(text).toContain('"small_model": "legacy/small"')

    const after = yield* readConfigDoc(server, config)
    expect(after?.info.agents?.title?.model).toBeUndefined()
  }),
)

it.live("updates and clears subagent models independently while preserving sibling fields and legacy overrides", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-config-subagent-model-")))
    const global = path.join(tmp.path, "global")
    const config = path.join(global, "openrho.jsonc")
    yield* Effect.promise(() => fs.mkdir(global, { recursive: true }))
    yield* Effect.promise(() =>
      fs.writeFile(
        config,
        `{
  // keep this comment
  "model": "provider/model",
  "agent": {
    "explore": { "model": "legacy/fast" }
  },
  "agents": {
    "reviewer": {
      "mode": "subagent",
      "description": "Review changes"
    }
  }
}
`,
      ),
    )
    const server = yield* startServer(global)

    const setGeneral = yield* Effect.promise(() =>
      fetch(new URL("/api/experimental/config", server.base), {
        method: "PATCH",
        headers: { ...server.headers, "content-type": "application/json" },
        body: JSON.stringify({
          agents: {
            general: { model: "openai/gpt-5#high" },
            reviewer: { model: "anthropic/claude-sonnet-4-6" },
          },
        }),
      }),
    )
    expect(setGeneral.status).toBe(204)

    const afterSet = yield* readConfigDoc(server, config)
    expect(afterSet?.info.agents?.general?.model).toMatchObject({
      providerID: "openai",
      model: "gpt-5",
      variant: "high",
    })
    expect(afterSet?.info.agents?.reviewer?.model).toMatchObject({
      providerID: "anthropic",
      model: "claude-sonnet-4-6",
    })
    expect(afterSet?.info.agents?.reviewer?.description).toBe("Review changes")
    expect(afterSet?.info.agents?.explore?.model).toMatchObject({ providerID: "legacy", model: "fast" })

    const clearExploreAndReviewer = yield* Effect.promise(() =>
      fetch(new URL("/api/experimental/config", server.base), {
        method: "PATCH",
        headers: { ...server.headers, "content-type": "application/json" },
        body: JSON.stringify({
          agents: {
            explore: { model: null },
            reviewer: { model: null },
          },
        }),
      }),
    )
    expect(clearExploreAndReviewer.status).toBe(204)

    const text = yield* Effect.promise(() => fs.readFile(config, "utf8"))
    expect(text).toContain("// keep this comment")
    expect(text).not.toContain('"legacy/fast"')

    const afterClear = yield* readConfigDoc(server, config)
    expect(afterClear?.info.agents?.explore?.model).toBeUndefined()
    expect(afterClear?.info.agents?.reviewer?.model).toBeUndefined()
    expect(afterClear?.info.agents?.reviewer?.description).toBe("Review changes")
    expect(afterClear?.info.agents?.general?.model).toMatchObject({
      providerID: "openai",
      model: "gpt-5",
      variant: "high",
    })
  }),
)

it.live("preserves V1 agent and mode sibling fields when setting or clearing their model", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("opencode-config-v1-agent-siblings-")))
    const global = path.join(tmp.path, "global")
    const config = path.join(global, "openrho.jsonc")
    yield* Effect.promise(() => fs.mkdir(global, { recursive: true }))
    yield* Effect.promise(() =>
      fs.writeFile(
        config,
        `{
  "agent": {
    "reviewer": {
      "mode": "subagent",
      "description": "Strict code reviewer",
      "prompt": "Check edge cases",
      "model": "legacy/old"
    },
    "explore": {
      "prompt": "Stay concise",
      "model": "legacy/fast"
    }
  },
  "mode": {
    "audit": {
      "prompt": "Audit security",
      "model": "legacy/audit"
    }
  }
}
`,
      ),
    )
    const server = yield* startServer(global)

    const patchSet = yield* Effect.promise(() =>
      fetch(new URL("/api/experimental/config", server.base), {
        method: "PATCH",
        headers: { ...server.headers, "content-type": "application/json" },
        body: JSON.stringify({
          agents: {
            reviewer: { model: "anthropic/claude-sonnet-4-6#high" },
            explore: { model: null },
            audit: { model: "openai/gpt-5" },
          },
        }),
      }),
    )
    expect(patchSet.status).toBe(204)

    const afterSet = yield* readConfigDoc(server, config)
    expect(afterSet?.info.agents?.reviewer).toMatchObject({
      mode: "subagent",
      description: "Strict code reviewer",
      system: "Check edge cases",
      model: { providerID: "anthropic", model: "claude-sonnet-4-6", variant: "high" },
    })
    expect(afterSet?.info.agents?.explore?.model).toBeUndefined()
    expect(afterSet?.info.agents?.explore?.system).toBe("Stay concise")
    expect(afterSet?.info.agents?.audit).toMatchObject({
      mode: "primary",
      system: "Audit security",
      model: { providerID: "openai", model: "gpt-5" },
    })

    const afterSetText = yield* Effect.promise(() => fs.readFile(config, "utf8"))
    // Edited in place inside the V1 blocks without creating a duplicate native `agents` object.
    expect(afterSetText).not.toContain('"agents"')
    expect(afterSetText).toContain('"variant": "high"')

    const patchClearReviewer = yield* Effect.promise(() =>
      fetch(new URL("/api/experimental/config", server.base), {
        method: "PATCH",
        headers: { ...server.headers, "content-type": "application/json" },
        body: JSON.stringify({ agents: { reviewer: { model: null } } }),
      }),
    )
    expect(patchClearReviewer.status).toBe(204)

    const afterClear = yield* readConfigDoc(server, config)
    expect(afterClear?.info.agents?.reviewer?.model).toBeUndefined()
    expect(afterClear?.info.agents?.reviewer?.mode).toBe("subagent")
    expect(afterClear?.info.agents?.reviewer?.description).toBe("Strict code reviewer")
    expect(afterClear?.info.agents?.reviewer?.system).toBe("Check edge cases")

    const afterClearText = yield* Effect.promise(() => fs.readFile(config, "utf8"))
    expect(afterClearText).not.toContain('"agents"')
    expect(afterClearText).not.toContain('"variant"')
  }),
)

it.live("prunes agents block back to pristine file when a newly set subagent model is cleared", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-config-subagent-prune-")))
    const global = path.join(tmp.path, "global")
    const config = path.join(global, "openrho.jsonc")
    yield* Effect.promise(() => fs.mkdir(global, { recursive: true }))
    yield* Effect.promise(() =>
      fs.writeFile(
        config,
        `{
  // keep comment
  "model": "provider/model"
}
`,
      ),
    )
    const server = yield* startServer(global)

    const set = yield* Effect.promise(() =>
      fetch(new URL("/api/experimental/config", server.base), {
        method: "PATCH",
        headers: { ...server.headers, "content-type": "application/json" },
        body: JSON.stringify({ agents: { explore: { model: "anthropic/claude-haiku-4-5#low" } } }),
      }),
    )
    expect(set.status).toBe(204)

    const clear = yield* Effect.promise(() =>
      fetch(new URL("/api/experimental/config", server.base), {
        method: "PATCH",
        headers: { ...server.headers, "content-type": "application/json" },
        body: JSON.stringify({ agents: { explore: { model: null } } }),
      }),
    )
    expect(clear.status).toBe(204)

    const text = yield* Effect.promise(() => fs.readFile(config, "utf8"))
    expect(text).toContain("// keep comment")
    expect(text).not.toContain('"agents"')
  }),
)

function readConfigDoc(server: { base: string; headers: Record<string, string> }, configPath: string) {
  return Effect.gen(function* () {
    const response = yield* Effect.promise(() =>
      fetch(new URL("/api/config", server.base), { headers: server.headers }),
    )
    const entries = Schema.decodeUnknownSync(Schema.Array(Config.Entry))(yield* Effect.promise(() => response.json()))
    return entries.find((entry): entry is Config.Document => entry.type === "document" && entry.path === configPath)
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}
