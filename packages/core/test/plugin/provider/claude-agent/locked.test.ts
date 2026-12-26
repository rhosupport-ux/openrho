import type { LanguageModelV3 } from "@ai-sdk/provider"
import { AISDK } from "@openrho/core/aisdk"
import { Credential } from "@openrho/core/credential"
import { Integration } from "@openrho/core/integration"
import { KV } from "@openrho/core/kv"
import { Model } from "@openrho/core/model"
import { Plugin } from "@openrho/core/plugin"
import { PluginHost } from "@openrho/core/plugin/host"
import { ClaudeAgentPlugin, ID } from "@openrho/core/plugin/provider/claude-agent/index"
import { ClaudeIntegration } from "@openrho/core/plugin/provider/claude-agent/integration"
import { ClaudeProvider } from "@openrho/core/plugin/provider/claude-agent/provider"
import { expect } from "bun:test"
import { Effect } from "effect"
import { testEffect } from "../../../lib/effect"
import { PluginTestLayer } from "../../fixture"

const it = testEffect(PluginTestLayer)
const integrationID = Integration.ID.make(ClaudeProvider.ID)
const WAITING = "waiting for Anthropic's OK"

// The plugin as OpenRho ships it, for somebody who chatted on a Claude plan before.
const start = Effect.gen(function* () {
  const credentials = yield* Credential.Service
  yield* credentials.create({
    integrationID,
    value: Credential.External.make({
      type: "external",
      methodID: Integration.MethodID.make(ClaudeIntegration.METHOD_ID),
    }),
  })
  const storage = PluginHost.storage(yield* KV.Service, ID)
  yield* storage.set("models", { models: [{ id: "opus", name: "Opus", efforts: ["high"] }] })
  yield* ClaudeAgentPlugin.effect(yield* PluginHost.make(yield* Plugin.Service, ID))
})

it.live("the Claude plan stands in its place, says what it waits for, and nobody can connect it", () =>
  Effect.gen(function* () {
    yield* start
    const integration = yield* (yield* Integration.Service).get(integrationID)
    expect(integration?.name).toBe("Claude Agent")
    expect(integration?.methods).toEqual([])
    expect(integration?.metadata?.locked).toContain(WAITING)
    expect(integration?.connections[0]?.status).toMatchObject({ status: "needs_auth" })
    expect(integration?.connections[0]?.status?.message).toContain(WAITING)
  }),
)

it.live("a chat begun on it keeps its model, is offered to no new chat, and gets the reason instead of a reply", () =>
  Effect.gen(function* () {
    yield* start
    const model = (yield* (yield* Model.Service).all()).find((item) => item.providerID === ClaudeProvider.ID)
    expect(model).toMatchObject({ id: "opus", name: "Opus", status: "deprecated" })
    const aisdk = yield* AISDK.Service
    const language = (yield* aisdk.language(model!)) as LanguageModelV3
    const failed = yield* Effect.promise(() =>
      Promise.resolve(language.doStream({ prompt: [] })).then(
        () => undefined,
        (error: Error) => error.message,
      ),
    )
    expect(failed).toContain(WAITING)
    expect(failed).toContain("API key")
    expect(failed).not.toContain("Claude Code")
  }),
)
