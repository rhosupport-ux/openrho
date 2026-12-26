import { expect } from "bun:test"
import { Location } from "@openrho/core/location"
import { Mcp } from "@openrho/core/mcp/index"
import { Model } from "@openrho/core/model"
import { Plugin } from "@openrho/core/plugin"
import { PluginHost } from "@openrho/core/plugin/host"
import { Provider } from "@openrho/core/provider"
import { Session } from "@openrho/core/session"
import { Tool } from "@openrho/core/tool"
import { ThisComputerTool } from "@openrho/core/tool/plugin/this-computer"
import { Global } from "@openrho/util/global"
import { Effect, Layer } from "effect"
import { testEffect } from "./lib/effect"
import { executeTool, toolIdentity } from "./lib/tool"
import { makePluginTestLayer } from "./plugin/fixture"

const it = testEffect(makePluginTestLayer())

const ask = Effect.fnUntraced(function* (input: Record<string, unknown>) {
  const host = yield* PluginHost.make(yield* Plugin.Service, "test")
  yield* ThisComputerTool.Plugin.effect(host)
  const location = yield* Location.Service
  const session = yield* (yield* Session.Service).create({
    location: Location.Ref.make({ directory: location.directory }),
    model: Model.Ref.make({ providerID: Provider.ID.make("test"), id: Model.ID.make("chat") }),
  })
  return yield* executeTool(yield* Tool.Service, {
    sessionID: session.id,
    ...toolIdentity,
    call: { type: "tool-call", id: "call_this_computer", name: ThisComputerTool.name, input },
  })
})

it.live("names the person's own picture model, which no list of chat models has", () =>
  Effect.gen(function* () {
    const providers = yield* Provider.Service
    yield* providers.transform((editor) =>
      editor.models.update(Provider.ID.make("test"), Model.ID.make("painter"), (model) => {
        model.type = "image"
        model.name = "Painter"
      }),
    )
    const result = yield* ask({ kind: "picture", memory: "4000 GB" })
    expect(result.metadata).toMatchObject({
      verdict: "no",
      ownModel: { provider: "test", model: "painter", name: "Painter" },
    })
    expect(JSON.stringify(result.content)).toContain("test/painter")
  }),
)

it.live("a size without its unit leaves the verdict open instead of calling the computer strong", () =>
  Effect.gen(function* () {
    expect((yield* ask({ kind: "other", memory: 24 })).metadata).toMatchObject({ verdict: "not_known" })
    expect((yield* ask({ kind: "language_model", fileSize: "9".repeat(400) })).metadata).toMatchObject({
      verdict: "not_known",
    })
  }),
)

// Our connector lists the tool as `image.generate`; the model calls it by its registered name.
const connector = Layer.mock(Mcp.Service, {
  tools: () =>
    Effect.succeed([
      {
        server: Mcp.ServerName.make("rhobear"),
        name: "image.generate",
        inputSchema: { type: "object" as const },
        _meta: { rhobear: { available: true, price_usd: 0.4 } },
      },
    ]),
})

const itConnected = testEffect(makePluginTestLayer(undefined, undefined, [Mcp.node.replace(connector)]))

itConnected.live("the model is told the name the connector's tool is called by", () =>
  Effect.gen(function* () {
    const { mkdir, rm, writeFile } = yield* Effect.promise(() => import("node:fs/promises"))
    const { join } = yield* Effect.promise(() => import("node:path"))
    // The account file is the whole sign-in: the token would live in the credential store, which this test has none of.
    yield* Effect.promise(() => mkdir(Global.Path.data, { recursive: true }))
    const account = join(Global.Path.data, "cloud.json")
    yield* Effect.promise(() =>
      writeFile(
        account,
        JSON.stringify({
          url: "https://cloud.example.test",
          email: "person@example.test",
          sessionId: "session-1",
          signedInAt: "2026-01-01T00:00:00Z",
        }),
      ),
    )
    yield* Effect.addFinalizer(() => Effect.promise(() => rm(account, { force: true })))

    const result = yield* ask({ kind: "picture", memory: "4000 GB" })
    expect(result.metadata).toMatchObject({ ours: { state: "ready", tool: "rhobear_image_generate" } })
    expect(JSON.stringify(result.content)).toContain("rhobear_image_generate")
  }),
)
