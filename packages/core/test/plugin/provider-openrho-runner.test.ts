import { Config } from "@openrho/core/config"
import { Model } from "@openrho/core/model"
import { Plugin } from "@openrho/core/plugin"
import { PluginHost } from "@openrho/core/plugin/host"
import { ProviderPlugins } from "@openrho/core/plugin/provider"
import { make, OpenRhoRunnerPlugin } from "@openrho/core/plugin/provider/openrho-runner"
import { Provider } from "@openrho/core/provider"
import { describe, expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import { eventually } from "../lib/eventually"
import { testEffect } from "../lib/effect"
import { PluginTestLayer } from "./fixture"

const it = testEffect(Layer.merge(PluginTestLayer, Config.testLayer()))

describe("OpenRhoRunnerPlugin", () => {
  test("is registered as a built-in provider plugin", () => {
    expect(ProviderPlugins.map((item) => item.id)).toContain(OpenRhoRunnerPlugin.id)
  })

  it.live("finds the runner on the port and key it picked, and drops its models when it is gone", () => {
    let up = true
    return Effect.acquireUseRelease(
      Effect.sync(() =>
        Bun.serve({
          hostname: "127.0.0.1",
          port: 0,
          fetch: (request) =>
            request.headers.get("authorization") === "Bearer made-up"
              ? Response.json({
                  data: [
                    {
                      id: "maker.Tiny.Q4_K_M",
                      context_length: 40960,
                      architecture: { input_modalities: ["text", "image"] },
                    },
                    { id: "own.Loaded", context_length: 131072, meta: { n_ctx: 8192 } },
                  ],
                })
              : new Response("no", { status: 401 }),
        }),
      ),
      (server) =>
        Effect.gen(function* () {
          const plugin = yield* Plugin.Service
          const host = yield* PluginHost.make(plugin, "test")
          yield* make({
            find: async () => (up ? { origin: server.url.origin, apiKey: "made-up" } : undefined),
            name: async (id) => (id === "maker.Tiny.Q4_K_M" ? "Tiny Q4_K_M" : undefined),
            interval: "50 millis",
          }).effect(host)
          const providers = yield* Provider.Service
          const models = yield* Model.Service
          const providerID = Provider.ID.make("openrho")
          const tiny = yield* eventually(
            models.get(providerID, Model.ID.make("maker.Tiny.Q4_K_M")),
            (model) => model !== undefined,
          )
          expect(tiny).toMatchObject({ name: "Tiny Q4_K_M", capabilities: { input: ["text", "image"], tools: true } })
          expect(tiny?.limit.context).toBe(40960)
          // What the runner has really given a loaded model counts over what the model was made for.
          expect((yield* models.get(providerID, Model.ID.make("own.Loaded")))?.limit.context).toBe(8192)
          expect((yield* providers.get(providerID))?.settings).toMatchObject({ apiKey: "made-up" })

          up = false
          yield* eventually(models.get(providerID, Model.ID.make("maker.Tiny.Q4_K_M")), (model) => model === undefined)
        }),
      (server) => Effect.promise(() => server.stop(true)),
    )
  })
})
