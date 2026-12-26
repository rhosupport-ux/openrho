import { Plugin } from "@openrho/core/plugin"
import { PluginHost } from "@openrho/core/plugin/host"
import { makeRhoPlugin } from "@openrho/core/plugin/provider/rhobear"
import { WebSearch } from "@openrho/core/websearch"
import { expect } from "bun:test"
import { Effect } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { testEffect } from "../lib/effect"
import { PluginTestLayer } from "./fixture"

const it = testEffect(PluginTestLayer)

it.effect("tells somebody without credit what the cloud said: where to add credit", () => Effect.gen(function* () {
  const { mkdtemp, rm, writeFile } = yield* Effect.promise(() => import("node:fs/promises"))
  const { tmpdir } = yield* Effect.promise(() => import("node:os"))
  const { join } = yield* Effect.promise(() => import("node:path"))
  const home = yield* Effect.acquireRelease(
    Effect.promise(() => mkdtemp(join(tmpdir(), "rho-search-test-"))),
    (path) => Effect.promise(() => rm(path, { recursive: true, force: true })),
  )
  yield* Effect.promise(() => writeFile(join(home, "cloud.json"), JSON.stringify({
    url: "https://cloud.example.test",
    email: "person@example.test",
    sessionId: "session-1",
    signedInAt: "2026-01-01T00:00:00Z",
  })))
  const secrets = new Map([["rho-session-session-1", "token-1"]])
  const vault = {
    available: async () => null,
    get: async (id: string) => secrets.get(id) ?? null,
    probe: async (id: string) => secrets.get(id) ?? null,
    set: async () => {},
    delete: async () => {},
  }
  const requests: { url: string; headers: Record<string, string>; body: any }[] = []
  let initialized = false
  const http = HttpClient.make((request) =>
    Effect.sync(() => {
      if (request.body._tag !== "Uint8Array") throw new Error(`Unexpected request body: ${request.body._tag}`)
      const body = JSON.parse(new TextDecoder().decode(request.body.body))
      requests.push({ url: request.url, headers: request.headers, body })
      if (body.method === "notifications/initialized") {
        if (request.headers["mcp-session-id"] !== "mcp-session-1") throw new Error("notifications/initialized must carry the mcp-session-id header")
        initialized = true
        return HttpClientResponse.fromWeb(request, new Response(null, { status: 202 }))
      }
      const initialize = body.method === "initialize"
      if (body.method === "tools/call" && !initialized) {
        return HttpClientResponse.fromWeb(
          request,
          new Response(JSON.stringify({ jsonrpc: "2.0", id: 2, error: { code: -32002, message: "notifications/initialized not received" } }), {
            status: 200,
            headers: { "content-type": "application/json" },
          }),
        )
      }
      return HttpClientResponse.fromWeb(
        request,
        new Response(
          JSON.stringify(initialize
            ? { jsonrpc: "2.0", id: 1, result: {} }
            : {
                jsonrpc: "2.0",
                id: 2,
                result: {
                  content: [{ type: "text", text: "allowance_exhausted: Your credit cannot pay for this result. Add API credit at /buy/api." }],
                  isError: true,
                },
              }),
          {
            status: 200,
            headers: {
              "content-type": "application/json",
              ...(initialize ? { "mcp-session-id": "mcp-session-1" } : {}),
            },
          },
        ),
      )
    }),
  )
  const plugin = yield* Plugin.Service
  const host = yield* PluginHost.make(plugin, "test")
  yield* makeRhoPlugin({ home, vault, label: "test" }).effect(host).pipe(
    Effect.provideService(HttpClient.HttpClient, http),
  )
  const websearch = yield* WebSearch.Service
  expect(yield* websearch.providers()).toContainEqual({ id: WebSearch.ID.make("rhobear"), name: "RHOBEAR Search" })
  const failure = yield* websearch.query({ query: "rho" }).pipe(Effect.flip)
  // The tool shows this sentence only for a WebSearchMcp.ToolError; anything else reads as "Unable to search the web for rho".
  expect(String((failure as WebSearch.RequestError).cause)).toContain("Add API credit")
}))
