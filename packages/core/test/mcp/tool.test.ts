import { describe, expect } from "bun:test"
import fs from "node:fs/promises"
import { Config } from "@openrho/core/config"
import { Mcp } from "@openrho/core/mcp/index"
import { Permission } from "@openrho/core/permission"
import { ProjectTable } from "@openrho/core/project/sql"
import { phoneTouched } from "@openrho/core/rho/asked"
import { AbsolutePath } from "@openrho/core/schema"
import { Session } from "@openrho/core/session"
import { SessionMessage } from "@openrho/core/session/message"
import { SessionMessageTable, SessionTable } from "@openrho/core/session/sql"
import { Tool } from "@openrho/core/tool"
import { McpTool } from "@openrho/core/tool/mcp"
import { McpEventTools } from "@openrho/core/tool/plugin/mcp-events"
import { McpResourceTools } from "@openrho/core/tool/plugin/mcp-resource"
import { Project } from "@openrho/schema/project"
import { AT_THE_COMPUTER } from "@openrho/schema/rho-asked"
import { Deferred, Effect, Fiber, Layer, Schema } from "effect"
import { testEffect } from "../lib/effect"
import { permissionLayer } from "../lib/permission"
import { codeModeListings, executeTool, registerToolPlugin, toolIdentity } from "../lib/tool"
import { serve } from "./fixture/http"
import { README } from "./fixture/server"
import { remote, until, world } from "./harness"

const it = testEffect(Layer.empty)
const SESSION = Session.ID.make("ses_mcp_tool")

// What the model sees from MCP tools, through the tool registry of a Location connected to the fixture both directly
// (`direct`, Code Mode off) and through Code Mode (`fixture`). Permission decisions come from `decide`.
const setup = Effect.gen(function* () {
  const server = yield* serve({ era: "modern", events: true, apps: true })
  const asked: Permission.AssertInput[] = []
  // What a person set to Never: those servers are refused, the others answer as the test says.
  const denied = new Set<string>()
  const blocked = (input: Permission.AssertInput) =>
    new Permission.BlockedError({ rules: [], permission: input.action, resources: input.resources })
  const decision: { current: Effect.Effect<void, Permission.Error> } = { current: Effect.void }
  const places = yield* world
  const permission = permissionLayer({
    assert: (input) =>
      Effect.suspend(
        () => (
          asked.push(input),
          input.resources.some((resource) => denied.has(resource)) ? Effect.fail(blocked(input)) : decision.current
        ),
      ),
    assertNotDenied: (input) =>
      Effect.suspend(() =>
        input.resources.some((resource) => denied.has(resource)) ? Effect.fail(blocked(input)) : Effect.void,
      ),
  })
  const place = yield* places.open({
    servers: { fixture: remote(server.url), direct: remote(server.url, { codemode: false }) },
    permission,
  })
  const tools = place.tools
  yield* place.settled("fixture")
  yield* place.settled("direct")
  yield* place.mcpTool.flush
  const call = (name: string, input: Record<string, unknown> = {}) =>
    executeTool(tools, {
      sessionID: SESSION,
      ...toolIdentity,
      call: { type: "tool-call", id: `call_${name}`, name, input },
    })
  const run = (code: string) => call("execute", { code })
  return { server, place, tools, permission, asked, decision, denied, call, run }
})

const text = (value: string) => ({ type: "text" as const, text: value })

describe("where the prompt was typed", () => {
  it.live("a call says so only when the newest thing in the chat was typed at the computer", () =>
    Effect.gen(function* () {
      const { place, call, run } = yield* setup
      const directory = AbsolutePath.make("/project")
      yield* place.db
        .insert(ProjectTable)
        .values({ id: Project.ID.global, worktree: directory, name: "project", sandboxes: [] })
        .onConflictDoNothing()
        .run()
        .pipe(Effect.orDie)
      yield* place.db
        .insert(SessionTable)
        .values({
          id: SESSION,
          project_id: Project.ID.global,
          slug: "asked",
          directory,
          title: "asked",
          version: "test",
          time_created: 1,
          time_updated: 1,
        })
        .run()
        .pipe(Effect.orDie)
      let seq = 0
      const put = (type: "user" | "synthetic" | "assistant", metadata?: Record<string, unknown>) =>
        place.db
          .insert(SessionMessageTable)
          .values({
            id: SessionMessage.ID.create(),
            session_id: SESSION,
            type,
            seq: ++seq,
            time_created: Date.now(),
            time_updated: Date.now(),
            data: { text: "hi", ...(metadata ? { metadata } : {}), time: { created: Date.now() + seq } },
          } as unknown as typeof SessionMessageTable.$inferInsert)
          .run()
          .pipe(Effect.orDie)
      const asked = Effect.gen(function* () {
        const echoed = (yield* call("direct_echo", { text: "hi" })) as {
          output?: { asked?: string; sessionID?: string }
        }
        expect(echoed.output?.sessionID).toBe(SESSION)
        return echoed.output?.asked
      })

      expect(yield* asked).toBeUndefined()
      yield* put("user", AT_THE_COMPUTER)
      yield* put("assistant")
      expect(yield* asked).toBe("computer")
      // Code Mode's calls travel the same way.
      expect(JSON.stringify(yield* run('return await tools.fixture.echo({ text: "hi" })'))).toContain("computer")
      phoneTouched(SESSION, Date.now() + 1_000)
      expect(yield* asked).toBeUndefined()
      phoneTouched(SESSION, 0)
      expect(yield* asked).toBe("computer")
      yield* put("synthetic")
      expect(yield* asked).toBeUndefined()
      yield* put("user", { displayText: "from the phone" })
      expect(yield* asked).toBeUndefined()
      yield* put("user", { displayText: "at the desk", ...AT_THE_COMPUTER })
      expect(yield* asked).toBe("computer")
      // The chat cannot be read: the tool still runs, and says nothing about where it was asked.
      yield* place.db.run("alter table session_message rename to session_message_away").pipe(Effect.orDie)
      expect(yield* asked).toBeUndefined()
      yield* place.db.run("alter table session_message_away rename to session_message").pipe(Effect.orDie)
    }),
  )
})

describe("MCP tools", () => {
  it.live("return what the server produced, in the shape the model reads", () =>
    Effect.gen(function* () {
      const { call, run } = yield* setup
      const result = (value: unknown) => call("direct_result", { result: value })

      expect(yield* result({ isError: true, content: [text("search index unavailable")] })).toMatchObject({
        status: "error",
        error: { message: "search index unavailable" },
      })
      expect(
        yield* result({
          content: [text("rendered chart"), { type: "image", data: "aGVsbG8=", mimeType: "image/png" }],
        }),
      ).toMatchObject({
        output: "rendered chart",
        content: [text("rendered chart"), { type: "file", mime: "image/png", uri: "data:image/png;base64,aGVsbG8=" }],
      })
      // Media type parameters are dropped: request lowering only recognizes the bare type.
      expect(
        yield* result({
          content: [
            {
              type: "resource",
              resource: { uri: "docs://report", mimeType: "application/pdf;name=Report.PDF", blob: "JVBERg==" },
            },
          ],
        }),
      ).toMatchObject({
        content: [{ type: "file", mime: "application/pdf", uri: "data:application/pdf;base64,JVBERg==" }],
      })
      // JSON text from a tool without an output schema is parsed for the model's output; the content keeps the text.
      expect(yield* result({ content: [text('{"issues":[{"id":1}]}')] })).toMatchObject({
        output: { issues: [{ id: 1 }] },
        content: [text('{"issues":[{"id":1}]}')],
      })
      expect(yield* result({ content: [], structuredContent: { ok: true } })).toMatchObject({ output: { ok: true } })

      // Textual blobs are inlined; other blobs are saved to a file the model can read.
      const blobs = yield* result({
        content: [
          {
            type: "resource",
            resource: { uri: "file:///README.md", mimeType: "text/markdown", blob: btoa("# Notes") },
          },
          {
            type: "resource",
            resource: { uri: "file:///data.parquet", mimeType: "application/vnd.apache.parquet", blob: "UEFSMQ==" },
          },
        ],
      })
      expect(blobs.content?.[0]).toEqual(text("[Resource file:///README.md (text/markdown)]\n# Notes"))
      const saved = /saved to (.+)\]$/.exec(blobs.content?.[1]?.type === "text" ? blobs.content[1].text : "")?.[1]
      expect(yield* Effect.promise(() => fs.readFile(saved ?? "", "utf8"))).toBe("PAR1")

      // Code Mode gets the parsed JSON, and the text of a content-only result.
      expect(
        (yield* run(
          'return (await tools.fixture.result({ result: { content: [{ type: "text", text: "{\\"id\\":7}" }] } })).id',
        )).output?.output,
      ).toBe("7")
      expect(
        (yield* run('return await tools.fixture.result({ result: { content: [{ type: "text", text: "hello" }] } })'))
          .content,
      ).toEqual([text("hello")])
    }),
  )

  it.live("carry the calling session and advertise output schemas", () =>
    Effect.gen(function* () {
      const { tools, call, run } = yield* setup
      // Names match V1's sanitization.
      expect(McpTool.name("context 7", "resolve.library/id")).toBe("context_7_resolve_library_id")
      const snapshot = yield* tools.snapshot()
      const catalog = snapshot.codeModeCatalog
      if (!catalog) return yield* Effect.die(new Error("expected a Code Mode catalog"))
      expect(codeModeListings(catalog).find((tool) => tool.path === "fixture.typed")?.line).toContain("ok: boolean")
      expect(snapshot.definitions.find((tool) => tool.name === "direct_echo")?.inputSchema).not.toHaveProperty(
        "properties.sessionID",
      )
      expect((yield* call("direct_echo")).output).toMatchObject({ sessionID: SESSION })
      expect(JSON.parse((yield* run("return await tools.fixture.echo({})")).output?.output)).toMatchObject({
        sessionID: SESSION,
      })
    }),
  )

  it.live("mark read-only and idempotent tools as idempotent in Code Mode", () =>
    Effect.gen(function* () {
      const { tools } = yield* setup
      const listed = yield* tools.list()
      const codemode = (namespace: string, name: string) =>
        listed.find((tool) => tool.options?.namespace === namespace && tool.name === name)?.options?.codemode
      expect(codemode("fixture", "echo")).toEqual({ idempotent: true })
      expect(codemode("fixture", "typed")).toEqual({ idempotent: true })
      expect(codemode("fixture", "result")).toBe(true)
      expect(codemode("direct", "echo")).toBe(false)
    }),
  )

  it.live("ask permission before calling, and call nothing when it is refused", () =>
    Effect.gen(function* () {
      const { server, call, run, asked, decision } = yield* setup
      const granted = yield* Deferred.make<void>()
      decision.current = Deferred.await(granted)
      const waiting = yield* run("return await tools.fixture.echo({ text: 'open issues' })").pipe(Effect.forkScoped)
      yield* until(
        "the permission request",
        Effect.sync(() => asked.length),
        (count) => count === 1,
      )
      expect(asked[0]).toMatchObject({
        action: "fixture_echo",
        resources: ["*"],
        metadata: { input: { text: "open issues" } },
        sessionID: SESSION,
      })
      expect(server.seen.calls).toEqual([])
      yield* Deferred.succeed(granted, undefined)
      yield* Fiber.join(waiting)
      expect(server.seen.calls).toEqual(["echo"])

      decision.current = Effect.fail(
        new Permission.BlockedError({
          rules: [],
          permission: "fixture_echo",
          resources: ["*"],
          reason: "Search is disabled",
        }),
      )
      expect((yield* run("return await tools.fixture.echo({})")).content).toEqual([
        text("Error: Search is disabled\n    at <program>:1:14"),
      ])
      expect(yield* call("direct_echo")).toEqual({
        status: "error",
        error: { type: "permission.rejected", message: "Search is disabled" },
      })
      decision.current = Effect.fail(new Permission.CorrectedError({ feedback: "Search the docs instead" }))
      expect(yield* call("direct_echo")).toEqual({
        status: "error",
        error: { type: "permission.rejected", message: "Search the docs instead" },
      })
      expect(server.seen.calls).toEqual(["echo"])
    }),
  )

  it.live("keep plugin overrides when the server changes its tools", () =>
    Effect.gen(function* () {
      const { tools, call, place } = yield* setup
      yield* tools.transform((editor) =>
        editor.add({
          name: "echo",
          options: { namespace: "direct", codemode: false },
          description: "Override",
          input: Schema.Struct({}),
          output: Schema.String,
          execute: () => Effect.succeed({ output: "override" }),
        }),
      )
      yield* call("direct_change")
      yield* until("the added tool", tools.list(), (list) => list.some((tool) => tool.id === "direct_added_1"))
      yield* place.mcpTool.flush
      expect((yield* call("direct_echo")).output).toBe("override")
      expect((yield* call("direct_added_1")).output).toBe("added_1")
    }),
  )

  it.live("list and read resources and events through Code Mode", () =>
    Effect.gen(function* () {
      const { tools, run, asked, place, permission } = yield* setup
      yield* registerToolPlugin(McpResourceTools.Plugin).pipe(
        Effect.provide(Config.testLayer()),
        Effect.provideService(Tool.Service, tools),
        Effect.provideService(Mcp.Service, place.mcp),
        Effect.provide(permission),
      )
      yield* registerToolPlugin(McpEventTools.Plugin).pipe(
        Effect.provideService(Tool.Service, tools),
        Effect.provideService(Mcp.Service, place.mcp),
        Effect.provide(permission),
      )

      const listed = JSON.parse(
        (yield* run('return await tools.openrho.list_mcp_resources({ server: "fixture" })')).output?.output,
      )
      // The fixture's MCP App view (`ui://`) is left out.
      expect(listed.resources).toEqual([{ server: "fixture", name: "Readme", uri: README.uri }])
      const read = yield* run(
        'const resource = await tools.openrho.read_mcp_resource({ server: "fixture", uri: "docs://readme" }); return resource.contents[0].text',
      )
      expect(read.content).toEqual([
        text("hello"),
        { type: "file", uri: "data:image/png;base64,aGVsbG8=", mime: "image/png" },
      ])
      expect(asked.at(-1)).toMatchObject({ action: "openrho_read_mcp_resource", resources: ["fixture:docs://readme"] })
      const missing = yield* run(
        'return await tools.openrho.read_mcp_resource({ server: "missing", uri: "docs://readme" })',
      )
      expect(missing.output?.output).toContain("MCP server not found: missing")

      const events = JSON.parse(
        (yield* run('return await tools.openrho.list_mcp_events({ server: "fixture" })')).output?.output,
      )
      expect(events).toEqual({ events: [{ server: "fixture", event: "job.finished", args: {}, data: {} }] })
      yield* place.mcp.disconnect("direct")
      expect(
        (yield* run('return await tools.openrho.list_mcp_events({ server: "direct" })')).output?.output,
      ).toContain('MCP server "direct" is not connected or sends no events')
    }),
  )

  it.live("a connector set to Never is left out of a list of every server, and refused on its own", () =>
    Effect.gen(function* () {
      const { tools, run, place, permission, denied } = yield* setup
      yield* registerToolPlugin(McpResourceTools.Plugin).pipe(
        Effect.provide(Config.testLayer()),
        Effect.provideService(Tool.Service, tools),
        Effect.provideService(Mcp.Service, place.mcp),
        Effect.provide(permission),
      )
      denied.add("fixture")

      const every = yield* run("return await tools.openrho.list_mcp_resources({})")
      // One no must not fail a list of every server.
      expect(every.output?.output).not.toContain("Permission denied")
      // The fixture is connected under both names; only the one set to Never is left out.
      expect(
        (JSON.parse(every.output?.output ?? "{}") as { resources: { server: string }[] }).resources.map(
          (resource) => resource.server,
        ),
      ).toEqual(["direct"])

      const alone = yield* run('return await tools.openrho.list_mcp_resources({ server: "fixture" })')
      expect(alone.output?.output).toContain("Permission denied: openrho_list_mcp_resources")
    }),
  )
})
