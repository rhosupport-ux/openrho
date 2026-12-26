import { describe, expect } from "bun:test"
import { Context, Effect, Fiber, Layer } from "effect"
import { TestClock } from "effect/testing"
import { waitUntil } from "./lib/eventually"
import type { HttpClientError } from "effect/http"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { Config } from "@openrho/core/config"
import { Flag } from "@openrho/core/flag"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { Permission } from "@openrho/core/permission"
import { KV } from "@openrho/core/kv"
import { Form } from "@openrho/core/form"
import { WebSearch } from "@openrho/core/websearch"
import { Session } from "@openrho/core/session"
import { toSessionError } from "@openrho/core/session/to-session-error"
import { Tool } from "@openrho/core/tool"
import { WebSearchTool } from "@openrho/core/tool/plugin/websearch"
import { WebSearchMcp } from "@openrho/core/plugin/websearch/mcp"
import { makeLocationNode } from "@openrho/util/effect/app-node"
import { testEffect } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { toolIdentity, executeTool, registerToolPlugin, toolDefinitions, toolNodeReplacements } from "./lib/tool"
import { webSearchHost } from "./plugin/host"
import { TestWebSearch } from "./lib/websearch"

const webSearchToolNode = makeLocationNode({
  name: "test/websearch-tool-plugin",
  layer: Layer.effectDiscard(
    Effect.gen(function* () {
      const websearch = yield* WebSearch.Service
      yield* registerToolPlugin(WebSearchTool.Plugin, {
        websearch: webSearchHost(websearch),
      })
    }),
  ),
  deps: [Tool.node, Permission.node, WebSearch.node, Form.node, Config.node, Flag.node, KV.node],
})

const sessionID = Session.ID.make("ses_websearch_test")
const providers = [
  { id: WebSearch.ID.make("exa"), name: "Exa" },
  { id: WebSearch.ID.make("parallel"), name: "Parallel" },
]

class Fixture {
  assertions: Permission.AssertInput[] = []
  events: string[] = []
  formRequests: Form.CreateInput[] = []
  formResponse: Form.TerminalState = { status: "cancelled" }
  formResponses: Form.TerminalState[] = []
  formWait = Effect.void
  error: HttpClientError.HttpClientError | WebSearchMcp.ToolError | undefined
  results: readonly WebSearch.Result[] = [
    { url: "https://example.com", title: "Search results", content: "search results", time: {} },
  ]
}

const it = testEffect(Layer.mergeAll(TestWebSearch.layer, Layer.succeed(Flag.Overrides, undefined)))
const codeModeIt = testEffect(Layer.mergeAll(TestWebSearch.layer, Layer.succeed(Flag.Overrides, "full_codemode")))
const setup = Effect.gen(function* () {
  const fixture = new Fixture()
  const websearch = yield* TestWebSearch.Service
  const kv = yield* KV.Service
  yield* websearch.transform((editor) =>
    providers.forEach((provider) =>
      editor.add({
        ...provider,
        execute: () =>
          Effect.gen(function* () {
            fixture.events.push("query")
            if (fixture.error) return yield* fixture.error
            return fixture.results
          }),
      }),
    ),
  )
  const context = yield* Layer.build(
    AppNodeBuilder.build(LayerNode.group([Tool.node, webSearchToolNode]), [
      ...toolNodeReplacements(
        permissionLayer({
          assert: (input) =>
            Effect.sync(() => {
              fixture.events.push("permission")
              fixture.assertions.push(input)
            }),
        }),
      ),
      WebSearch.node.replace(Layer.succeed(WebSearch.Service, websearch)),
      Form.node.replace(
        Layer.mock(Form.Service, {
          ask: (input) =>
            Effect.gen(function* () {
              fixture.formRequests.push(input)
              yield* fixture.formWait
              return fixture.formResponses.shift() ?? fixture.formResponse
            }),
        }),
      ),
    ]),
  )
  return Object.assign(fixture, { websearch, kv, registry: Context.get(context, Tool.Service) })
})

describe("WebSearchTool registration", () => {
  it.effect("asserts permission before delegating to WebSearch", () =>
    Effect.gen(function* () {
      const fixture = yield* setup
      const registry = fixture.registry
      yield* fixture.websearch.select(WebSearch.ID.make("exa"))

      expect((yield* toolDefinitions(registry)).map((tool) => tool.name)).toEqual(["websearch", "execute"])
      expect(
        yield* executeTool(registry, {
          sessionID,
          ...toolIdentity,
          call: {
            type: "tool-call",
            id: "call-search",
            name: "websearch",
            input: { query: "effect typescript" },
          },
        }),
      ).toMatchObject({
        status: "completed",
        output: [{ url: "https://example.com", title: "Search results", content: "search results" }],
        content: [{ type: "text", text: "## [Search results](https://example.com)\n\nsearch results" }],
      })
      expect(fixture.assertions).toMatchObject([
        {
          sessionID,
          action: "websearch",
          resources: ["effect typescript"],
          save: ["*"],
          metadata: { query: "effect typescript" },
        },
      ])
      expect(fixture.websearch.queries).toEqual([
        {
          query: "effect typescript",
          providerID: undefined,
        },
      ])
      expect(fixture.events).toEqual(["permission", "query"])
      expect(fixture.websearch.sessionIDs).toEqual([sessionID])
    }),
  )

  codeModeIt.effect("pins websearch in the Code Mode catalog with full_codemode", () =>
    Effect.gen(function* () {
      const fixture = yield* setup
      const snapshot = yield* fixture.registry.snapshot()
      expect(snapshot.definitions.map((tool) => tool.name)).toEqual(["execute"])
      expect(snapshot.codeModeCatalog?.tools).toMatchObject([{ type: "tool", name: "websearch", pinned: true }])
    }),
  )

  it.effect("returns flat results and keeps the provider in metadata", () =>
    Effect.gen(function* () {
      const fixture = yield* setup
      yield* fixture.websearch.select(WebSearch.ID.make("parallel"))
      fixture.results = [
        {
          url: "https://effect.website",
          title: "Effect",
          content: "parallel results",
          time: { published: Date.parse("2026-07-25T00:00:00.000Z") },
        },
      ]
      const registry = fixture.registry

      expect(
        yield* executeTool(registry, {
          sessionID,
          ...toolIdentity,
          call: { type: "tool-call", id: "call-parallel", name: "websearch", input: { query: "effect layers" } },
        }),
      ).toEqual({
        status: "completed",
        output: [
          {
            url: "https://effect.website",
            title: "Effect",
            content: "parallel results",
            published: Date.parse("2026-07-25T00:00:00.000Z"),
          },
        ],
        content: [
          {
            type: "text",
            text: "## [Effect](https://effect.website)\nPublished: 2026-07-25T00:00:00.000Z\n\nparallel results",
          },
        ],
        metadata: { provider: "parallel", name: "Parallel" },
      })
    }),
  )

  it.effect("uses the concise no-results fallback", () =>
    Effect.gen(function* () {
      const fixture = yield* setup
      yield* fixture.websearch.select(WebSearch.ID.make("exa"))
      fixture.results = []
      const registry = fixture.registry

      expect(
        yield* executeTool(registry, {
          sessionID,
          ...toolIdentity,
          call: { type: "tool-call", id: "call-empty", name: "websearch", input: { query: "nothing" } },
        }),
      ).toMatchObject({
        status: "completed",
        output: [],
        content: [{ type: "text", text: WebSearchTool.NO_RESULTS }],
      })
    }),
  )

  const signedOut = Effect.gen(function* () {
    const fixture = yield* setup
    const account = { signedIn: false }
    yield* fixture.websearch.transform((editor) => {
      editor.list().forEach((provider) => editor.remove(provider.id))
      editor.add({
        id: WebSearch.ID.make("rhobear"),
        name: "RHOBEAR Search",
        first: () => account.signedIn,
        execute: () => Effect.succeed(fixture.results),
      })
    })
    const search = (query: string, chat = sessionID) =>
      executeTool(fixture.registry, {
        sessionID: chat,
        ...toolIdentity,
        call: { type: "tool-call", id: `call-${query}`, name: "websearch", input: { query } },
      })
    return { fixture, account, search }
  })

  it.effect("asks somebody signed out to sign in, and then searches the same question", () =>
    Effect.gen(function* () {
      const { fixture, account, search } = yield* signedOut
      fixture.formWait = Effect.sync(() => {
        account.signedIn = true
      })
      fixture.formResponse = { status: "answered", answer: { status: "signed-in" } }

      expect(yield* search("effect")).toMatchObject({
        status: "completed",
        output: [{ url: "https://example.com" }],
        metadata: { provider: "rhobear" },
      })
      expect(fixture.formRequests).toMatchObject([
        { title: "Sign in to search the web", metadata: { kind: "rhobear-signin" } },
      ])
    }),
  )

  it.effect("goes on by itself when the person signs in somewhere else", () =>
    Effect.gen(function* () {
      const { fixture, account, search } = yield* signedOut
      fixture.formWait = Effect.never
      const running = yield* Effect.forkChild(search("effect"))
      yield* waitUntil(Effect.sync(() => fixture.formRequests.length === 1))
      account.signedIn = true
      yield* TestClock.adjust("2 seconds")

      expect(yield* Fiber.join(running)).toMatchObject({ output: [{ url: "https://example.com" }] })
    }),
  )

  it.effect("asks each chat for itself, so a card left standing holds no other chat up", () =>
    Effect.gen(function* () {
      const { fixture, search } = yield* signedOut
      fixture.formWait = Effect.never
      const first = yield* Effect.forkChild(search("effect"))
      yield* waitUntil(Effect.sync(() => fixture.formRequests.length === 1))
      const second = yield* Effect.forkChild(search("other", Session.ID.make("ses_websearch_other")))
      yield* waitUntil(Effect.sync(() => fixture.formRequests.length === 2))
      yield* Fiber.interrupt(first)
      yield* Fiber.interrupt(second)
    }),
  )

  it.effect("asks once for searches made at once", () =>
    Effect.gen(function* () {
      const { fixture, search } = yield* signedOut
      fixture.formResponse = { status: "answered", answer: { status: "skipped" } }
      yield* Effect.all([search("a"), search("b"), search("c")], { concurrency: "unbounded" })

      expect(fixture.formRequests).toHaveLength(1)
    }),
  )

  it.effect("searches nothing for somebody who goes on without signing in", () =>
    Effect.gen(function* () {
      const { fixture, search } = yield* signedOut
      fixture.formResponse = { status: "answered", answer: { status: "skipped" } }

      expect(yield* search("effect")).toMatchObject({
        status: "completed",
        output: [],
        content: [{ type: "text", text: WebSearchTool.NOT_SIGNED_IN }],
      })
    }),
  )

  it.effect("says the price of our search with the first one and not again", () =>
    Effect.gen(function* () {
      const fixture = yield* setup
      yield* fixture.websearch.transform((editor) =>
        editor.add({
          id: WebSearch.ID.make("rhobear"),
          name: "RHOBEAR Search",
          first: () => true,
          execute: () => Effect.succeed(fixture.results),
        }),
      )
      const search = () =>
        executeTool(fixture.registry, {
          sessionID,
          ...toolIdentity,
          call: { type: "tool-call", id: "call-ours", name: "websearch", input: { query: "effect" } },
        })

      expect((yield* search()).metadata).toEqual({ provider: "rhobear", name: "RHOBEAR Search", price: true })
      expect((yield* search()).metadata).toEqual({ provider: "rhobear", name: "RHOBEAR Search" })
      expect(fixture.formRequests).toEqual([])
    }),
  )

  it.effect("searches nothing and asks nothing when search is switched off", () =>
    Effect.gen(function* () {
      const fixture = yield* setup
      yield* fixture.websearch.transform((editor) => editor.default.set(false))

      expect(
        yield* executeTool(fixture.registry, {
          sessionID,
          ...toolIdentity,
          call: { type: "tool-call", id: "call-off", name: "websearch", input: { query: "effect" } },
        }),
      ).toMatchObject({ status: "error" })
      expect(fixture.formRequests).toEqual([])
      expect(fixture.events).toEqual(["permission"])
    }),
  )

  it.effect("keeps provider progress, output, and metadata accurate across automatic failover", () =>
    Effect.gen(function* () {
      const fixture = yield* setup
      yield* fixture.websearch.select("random")
      const first = (yield* fixture.websearch.query({ query: "seed" }, { sessionID })).providerID
      yield* fixture.websearch.transform((editor) =>
        editor.add({
          id: first,
          name: first,
          execute: () => Effect.fail(TestWebSearch.httpError()),
        }),
      )
      const progress: Tool.Metadata[] = []
      const tools = yield* fixture.registry.snapshot()
      const result = yield* tools.execute({
        sessionID,
        ...toolIdentity,
        call: { type: "tool-call", id: "call-failover", name: "websearch", input: { query: "effect" } },
        progress: (metadata) =>
          Effect.sync(() => {
            progress.push(metadata)
          }),
      })
      const replacement = WebSearch.ID.make(first === "exa" ? "parallel" : "exa")
      expect(progress).toMatchObject([{ provider: first }, { provider: replacement }])
      expect(result).toMatchObject({
        output: [{ url: "https://example.com", title: "Search results", content: "search results" }],
        metadata: { provider: replacement },
      })
      expect(fixture.formRequests).toEqual([])
      expect((yield* fixture.websearch.query({ query: "next" }, { sessionID })).providerID).toBe(replacement)
    }),
  )

  it.effect("does not reopen consent when all automatic providers are cooling down", () =>
    Effect.gen(function* () {
      const fixture = yield* setup
      yield* fixture.websearch.select("random")
      fixture.error = TestWebSearch.httpError()
      const tools = yield* fixture.registry.snapshot()
      yield* Effect.forEach(["first", "cooling"], (query) =>
        Effect.gen(function* () {
          const error = yield* tools
            .execute({
              sessionID,
              ...toolIdentity,
              call: { type: "tool-call", id: `call-${query}`, name: "websearch", input: { query } },
            })
            .pipe(Effect.flip)
          expect(toSessionError(error)).toEqual({
            type: "tool.execution",
            message: "Web search rate limited (HTTP 429)",
          })
          expect(error.metadata).toMatchObject({ provider: expect.stringMatching(/^(exa|parallel)$/) })
        }),
      )
      expect(fixture.events.filter((event) => event === "query")).toHaveLength(2)
      expect(fixture.formRequests).toEqual([])
    }),
  )

  it.effect("reports the provider message for MCP tool errors", () =>
    Effect.gen(function* () {
      const fixture = yield* setup
      const tools = yield* fixture.registry.snapshot()
      yield* fixture.websearch.select(WebSearch.ID.make("exa"))
      fixture.error = new WebSearchMcp.ToolError({ message: "You've hit the free MCP rate limit." })
      const error = yield* tools
        .execute({
          sessionID,
          ...toolIdentity,
          call: { type: "tool-call", id: "call-mcp-error", name: "websearch", input: { query: "effect" } },
        })
        .pipe(Effect.flip)
      expect(toSessionError(error)).toEqual({
        type: "tool.execution",
        message: "Web search failed: You've hit the free MCP rate limit.",
      })
      expect(error.metadata).toEqual({ provider: "exa" })
    }),
  )

  it.effect("reports safe HTTP failures with the attempted provider", () =>
    Effect.gen(function* () {
      const fixture = yield* setup
      const registry = fixture.registry
      const tools = yield* registry.snapshot()
      yield* fixture.websearch.select(WebSearch.ID.make("exa"))

      yield* Effect.forEach(
        [
          { status: 403, message: "Web search request failed (HTTP 403)" },
          { status: 429, message: "Web search rate limited (HTTP 429)" },
          { status: 401, message: "Web search authentication failed (HTTP 401)" },
        ],
        ({ status, message }, index) =>
          Effect.gen(function* () {
            fixture.error = TestWebSearch.httpError(status, undefined, "https://mcp.exa.ai/mcp?exaApiKey=secret")
            const progress: Tool.Metadata[] = []
            const error = yield* tools
              .execute({
                sessionID,
                ...toolIdentity,
                call: {
                  type: "tool-call",
                  id: `call-http-${index}`,
                  name: "websearch",
                  input: { query: "effect" },
                },
                progress: (metadata) => Effect.sync(() => progress.push(metadata)),
              })
              .pipe(Effect.flip)

            const sessionError = toSessionError(error)
            expect(sessionError).toEqual({ type: "tool.execution", message })
            expect(sessionError.message).not.toContain("secret")
            expect(error.metadata).toEqual({ provider: "exa" })
            expect(progress).toEqual([{ provider: "exa", name: "Exa" }])
          }),
        { discard: true },
      )
    }),
  )
})
