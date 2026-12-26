import { describe, expect } from "bun:test"
import { Effect } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"
import { Credential } from "@openrho/core/credential"
import { Integration } from "@openrho/core/integration"
import { Plugin } from "@openrho/core/plugin"
import { PluginHost } from "@openrho/core/plugin/host"
import { ChatGPTPlugin } from "@openrho/core/plugin/provider/chatgpt"
import { testEffect } from "./lib/effect"
import { PluginTestLayer } from "./plugin/fixture"


const it = testEffect(PluginTestLayer)

// The account's live model list is unavailable, so no test reaches the network.
const unavailableModels = HttpClient.make((request) =>
  Effect.succeed(HttpClientResponse.fromWeb(request, Response.json({}, { status: 404 }))),
)

const addPlugin = Effect.fn(function* (http = unavailableModels) {
  const plugin = yield* Plugin.Service
  const host = yield* PluginHost.make(plugin, ChatGPTPlugin.id)
  yield* ChatGPTPlugin.effect(host).pipe(Effect.provideService(HttpClient.HttpClient, http))
})

const integrationID = Integration.ID.make("openai")
const methodID = Integration.MethodID.make("chatgpt-token-sharing")

const save = (id: Integration.ID, method: Integration.MethodID, label: string, metadata: Record<string, unknown>) =>
  Effect.gen(function* () {
    const credentials = yield* Credential.Service
    return yield* credentials.create({
      integrationID: id,
      label,
      value: Credential.OAuth.make({
        type: "oauth",
        methodID: method,
        access: "access",
        refresh: "refresh",
        expires: Date.now() + 60 * 60_000,
        metadata,
      }),
    })
  })

const labels = (id: Integration.ID) =>
  Effect.gen(function* () {
    const credentials = yield* Credential.Service
    return (yield* credentials.list(id)).map((row) => row.label)
  })

// The generic renewal logic, with a stand-in method whose name is the account's address.
const renewingMethod = Effect.fnUntraced(function* (id: Integration.ID, method: Integration.MethodID) {
  const integrations = yield* Integration.Service
  yield* integrations.transform((editor) => {
    editor.update(id, (integration) => (integration.name = "OpenAI"))
    editor.method.update({
      integrationID: id,
      method: { id: method, type: "oauth", label: "ChatGPT" },
      authorize: () =>
        Effect.succeed({
          mode: "code" as const,
          url: "https://example.com/authorize",
          instructions: "Paste the code",
          callback: (code: string) => {
            const [client = "", email = "", access = ""] = code.split(" ")
            return Effect.succeed(
              Credential.OAuth.make({
                type: "oauth",
                methodID: method,
                access,
                refresh: access,
                expires: 1,
                metadata: { client, email },
              }),
            )
          },
        }),
      label: (credential) => String(credential.metadata?.email),
      same: (saved, renewed) => saved.metadata?.client === renewed.metadata?.client,
    })
  })
  return integrations
})

const signIn = (integrations: Integration.Interface, id: Integration.ID, method: Integration.MethodID, code: string) =>
  Effect.gen(function* () {
    const attempt = yield* integrations.oauth.connect({ integrationID: id, methodID: method })
    yield* integrations.oauth.complete({ integrationID: id, attemptID: attempt.attemptID, code })
  })

describe("a name a person gives a login", () => {
  it.effect("naming a login 'OpenAI 2' keeps that name at the next start", () =>
    Effect.gen(function* () {
      const credentials = yield* Credential.Service
      const saved = yield* save(integrationID, methodID, "a@example.com", { clientID: "one", email: "a@example.com" })
      // The first start names it by its address; the person then names it.
      yield* addPlugin()
      yield* credentials.update(saved.id, { label: "OpenAI 2" })
      // The next start.
      yield* addPlugin()
      expect(yield* labels(integrationID)).toEqual(["OpenAI 2"])
    }),
  )

  it.effect("signing the same login in again keeps the name the person gave it", () =>
    Effect.gen(function* () {
      const credentials = yield* Credential.Service
      const fakeID = Integration.ID.make("fake-openai")
      const fakeMethod = Integration.MethodID.make("chatgpt")
      const integrations = yield* renewingMethod(fakeID, fakeMethod)
      const first = yield* save(fakeID, fakeMethod, "a@example.com", { client: "one", email: "a@example.com" })
      yield* credentials.update(first.id, { label: "OpenAI 2" })
      yield* signIn(integrations, fakeID, fakeMethod, "one a@example.com a2")
      expect(yield* labels(fakeID)).toEqual(["OpenAI 2"])
    }),
  )

  it.effect("a renewal that returns another account does not label that row with the old account's address", () =>
    Effect.gen(function* () {
      const fakeID = Integration.ID.make("fake-openai")
      const fakeMethod = Integration.MethodID.make("chatgpt")
      const integrations = yield* renewingMethod(fakeID, fakeMethod)
      yield* save(fakeID, fakeMethod, "a@example.com", { client: "one", email: "a@example.com" })
      // The person chose another account on OpenAI's page during the same reauthorization.
      yield* signIn(integrations, fakeID, fakeMethod, "one b@example.com b1")
      expect(yield* labels(fakeID)).toEqual(["b@example.com"])
    }),
  )
})
