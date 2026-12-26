import { describe, expect } from "bun:test"
import { Effect, Layer } from "effect"
import { Integration } from "@openrho/core/integration"
import { Provider } from "@openrho/core/provider"
import { ProviderBalance } from "@openrho/core/provider-balance"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { LayerNodePlatform } from "@openrho/util/effect/app-node-platform"
import { testEffect } from "./lib/effect"

const it = testEffect(Layer.empty)

const SECRET = "synthetic-secret-never-return-it"

// Providers as the settings file writes them: no saved key and no environment key.
const written = (id: string, settings: Record<string, unknown>) =>
  ({ ...Provider.Info.empty(Provider.ID.make(id)), settings }) satisfies Provider.Info

const read = (providers: Provider.Info[]) => {
  const requests: string[] = []
  const send = Object.assign(
    async (input: Request | string | URL, init?: RequestInit) => {
      const request = input instanceof Request ? new Request(input, init) : new Request(input.toString(), init)
      requests.push(request.headers.get("authorization") ?? "")

      return Response.json({ is_available: true, balance_infos: [{ currency: "USD", total_balance: "12.40" }] })
    },
    { preconnect: fetch.preconnect },
  )

  return ProviderBalance.Service.use((service) => service.list()).pipe(
    Effect.map((readings) => ({ readings, requests })),
    Effect.provide(
      AppNodeBuilder.build(ProviderBalance.node, [
        Integration.node.replace(
          Layer.mock(Integration.Service, {
            list: () => Effect.succeed([]),
            connection: { active: () => Effect.succeed(undefined) },
          } as never),
        ),
        Provider.node.replace(Layer.mock(Provider.Service, { all: () => Effect.succeed(providers) })),
        LayerNodePlatform.httpFetch.replace(LayerNodePlatform.fetchLayer(send)),
      ]),
    ),
  )
}

describe("a key written in the settings file", () => {
  it.effect("is read like any other key, and never comes back", () =>
    Effect.gen(function* () {
      const result = yield* read([written("deepseek", { apiKey: SECRET })])

      expect(result.readings).toMatchObject([{ provider: "deepseek", state: "ready", left: 12.4 }])
      expect(result.requests).toEqual([`Bearer ${SECRET}`])
      expect(JSON.stringify(result.readings)).not.toContain(SECRET)
    }),
  )

  it.effect("is told as one that does not say when its maker has no balance to read", () =>
    Effect.gen(function* () {
      const result = yield* read([written("mistral", { apiKey: SECRET })])

      expect(result.readings).toMatchObject([{ provider: "mistral", state: "not told" }])
      expect(result.requests).toEqual([])
    }),
  )

  it.effect("is not sent to its maker when it belongs to another address", () =>
    Effect.gen(function* () {
      const result = yield* read([written("deepseek", { apiKey: SECRET, baseURL: "https://gateway.example.com" })])

      expect(result.readings).toMatchObject([{ state: "not told" }])
      expect(result.requests).toEqual([])
    }),
  )

  it.effect("is nothing to read when there is none", () =>
    Effect.gen(function* () {
      const result = yield* read([written("deepseek", {}), written("openrouter", { apiKey: "" })])

      expect(result.readings).toEqual([])
    }),
  )
})
