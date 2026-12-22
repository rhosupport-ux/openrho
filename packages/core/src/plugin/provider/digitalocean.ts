import type { IntegrationOAuthMethodRegistration } from "@opencode/plugin/effect/integration"
import { define } from "@opencode/plugin/effect/plugin"
import { Clock, Effect, Option, Schema } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { App } from "../../app.js"
import { Credential } from "../../credential.js"
import { Integration } from "../../integration.js"
import { IntegrationConnection } from "../../integration/connection.js"
import { Model } from "../../model.js"
import { OauthLoopback } from "../../oauth/loopback.js"
import { Provider } from "../../provider.js"
import { SharedCache } from "../../shared-cache.js"
import type { PluginInternal } from "../internal.js"
import { activeCredential } from "./credential-settings.js"
import { oauthClients, reconnectMessage } from "./oauth-clients.js"
import { ProviderRefresh } from "./refresh.js"

const providerID = Provider.ID.make("digitalocean")
const integrationID = Integration.ID.make("digitalocean")
const methodID = Integration.MethodID.make("browser")

const clientID = oauthClients.digitalocean
const authorizeEndpoint = "https://cloud.digitalocean.com/v1/oauth/authorize"
const tokenEndpoint = "https://cloud.digitalocean.com/v1/oauth/token"
const revokeEndpoint = "https://cloud.digitalocean.com/v1/oauth/revoke"
const routersEndpoint = "https://api.digitalocean.com/v2/gen-ai/models/routers"
const callbackPath = "/auth/callback"
const RoutersResponse = Schema.Struct({
  model_routers: Schema.Array(Schema.Struct({ name: Schema.NonEmptyString })),
})
type Routers = (typeof RoutersResponse.Type)["model_routers"]
const Token = Schema.Struct({
  access_token: Schema.NonEmptyString,
  refresh_token: Schema.NonEmptyString,
  expires_in: Schema.optional(Schema.Number),
})
const decodeError = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({ error: Schema.optional(Schema.String), error_description: Schema.optional(Schema.String) }),
  ),
)

const oauth = (http: HttpClient.HttpClient) =>
  ({
    integrationID,
    method: {
      id: methodID,
      type: "oauth",
      label: "Login with DigitalOcean",
    },
    authorize: () =>
      Effect.gen(function* () {
        const flow = yield* OauthLoopback.codeFlow({ provider: "DigitalOcean", path: callbackPath })
        return {
          mode: "auto" as const,
          url: `${authorizeEndpoint}?${new URLSearchParams({
            response_type: "code",
            client_id: clientID,
            redirect_uri: flow.redirect,
            scope: "genai:read inference:query",
            code_challenge: flow.challenge,
            code_challenge_method: "S256",
            state: flow.state,
          })}`,
          instructions: "Complete authorization in your browser. This window will close automatically.",
          callback: flow.callback((received) =>
            exchange(http, {
              grant_type: "authorization_code",
              code: received.code,
              redirect_uri: flow.redirect,
              code_verifier: flow.verifier,
            }),
          ),
          submit: flow.submit,
        }
      }),
    // A sign-in made under the inherited client has no refresh token, so it ends when its access token does.
    refresh: (value) =>
      value.refresh
        ? exchange(http, { grant_type: "refresh_token", refresh_token: value.refresh })
        : Effect.fail(new Error(reconnectMessage("DigitalOcean"))),
  }) satisfies IntegrationOAuthMethodRegistration

function exchange(http: HttpClient.HttpClient, body: Record<string, string>) {
  return Effect.gen(function* () {
    const response = yield* http
      .execute(
        HttpClientRequest.post(tokenEndpoint).pipe(HttpClientRequest.bodyUrlParams({ ...body, client_id: clientID })),
      )
      .pipe(Effect.mapError(() => new Error("DigitalOcean token request failed")))
    if (response.status < 200 || response.status >= 300) {
      const error = Option.getOrUndefined(decodeError(yield* response.text.pipe(Effect.orElseSucceed(() => ""))))
      const detail = error?.error_description || error?.error || `HTTP ${response.status}`
      return yield* Effect.fail(new Error(`DigitalOcean sign-in failed: ${detail}`))
    }
    const token = yield* HttpClientResponse.schemaBodyJson(Token)(response).pipe(
      Effect.mapError(() => new Error("Invalid DigitalOcean token response")),
    )
    return Credential.OAuth.make({
      type: "oauth",
      methodID,
      access: token.access_token,
      refresh: token.refresh_token,
      expires: (yield* Clock.currentTimeMillis) + (token.expires_in ?? 3600) * 1000,
    })
  })
}

export const DigitalOceanPlugin = define({
  id: "opencode.provider.digitalocean",
  effect: Effect.fn(function* (ctx) {
    const cache = yield* SharedCache.Service
    const client = yield* HttpClient.HttpClient
    const http = HttpClient.filterStatusOk(client)
    const discovered = yield* ProviderRefresh.start({
      integrationID,
      initial: { routers: [] } as { readonly key?: string; readonly routers: Routers },
      active: ctx.integration.connection.active(integrationID),
      reload: ctx.provider.reload(),
      load: Effect.fn("DigitalOceanPlugin.load")(function* (current, options) {
        const { connection, credential } = yield* activeCredential(ctx, integrationID)
        if (!connection || credential?.type !== "oauth" || credential.methodID !== methodID)
          return { connection, value: { routers: [] }, poll: false }
        const key = `digitalocean:${IntegrationConnection.key(connection)}`
        // An expired token without a refresh token cannot be renewed, so it keeps the routers already loaded.
        if (!credential.refresh && credential.expires !== 0 && credential.expires <= (yield* Clock.currentTimeMillis))
          return { connection, value: current.key === key ? current : { key, routers: [] }, poll: false }
        const routers = yield* cache
          .get({
            key,
            ...options,
            load: Effect.gen(function* () {
              const latest = yield* ctx.integration.connection.resolve(connection)
              if (latest?.type !== "oauth" || latest.methodID !== methodID)
                return yield* Effect.fail(new Error("DigitalOcean connection has no OAuth credential"))
              const response = yield* http
                .execute(
                  HttpClientRequest.get(routersEndpoint).pipe(
                    HttpClientRequest.bearerToken(latest.access),
                    HttpClientRequest.acceptJson,
                    HttpClientRequest.setHeader("User-Agent", App.useragent(ctx.app)),
                  ),
                )
                .pipe(Effect.flatMap(HttpClientResponse.schemaBodyJson(RoutersResponse)), Effect.timeout("10 seconds"))
              return response.model_routers.toSorted((a, b) => a.name.localeCompare(b.name))
            }),
          })
          .pipe(Effect.orElseSucceed((): Routers => []))
        return { connection, value: { key, routers } }
      }),
    })

    yield* ctx.integration.transform((draft) => {
      draft.method.update({
        ...oauth(client),
        // DigitalOcean revokes by access token.
        revoke: (value) =>
          http
            .execute(
              HttpClientRequest.post(revokeEndpoint).pipe(
                HttpClientRequest.bearerToken(value.access),
                HttpClientRequest.bodyUrlParams({ token: value.access }),
              ),
            )
            .pipe(
              Effect.mapError((cause) => new Error("DigitalOcean revocation failed", { cause })),
              // Removal waits on this, so give up quickly; an unrevoked token just expires unused.
              Effect.timeout("5 seconds"),
            ),
      })
    })
    yield* ctx.provider.transform((evt) => {
      if (!evt.get(providerID)) return
      for (const router of discovered.current.routers) {
        const id = `router:${router.name}`
        if (evt.get(providerID)?.models.has(Model.ID.make(id))) continue
        evt.models.update(providerID, id, (draft) => {
          draft.name = router.name
          draft.family = Model.Family.make("digitalocean-inference-routers")
          draft.capabilities = { tools: true, input: ["text"], output: ["text"] }
          draft.limit = { context: 128_000, output: 8_192 }
        })
      }
    })
  }),
} satisfies PluginInternal.InternalPlugin)
