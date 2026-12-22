import { describe, expect, test } from "bun:test"
import { Deferred, Effect, Logger, Schedule } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { TestClock } from "effect/testing"
import { Credential } from "@opencode/core/credential"
import { Integration } from "@opencode/core/integration"
import { Model } from "@opencode/core/model"
import { Plugin } from "@opencode/core/plugin"
import { PluginHost } from "@opencode/core/plugin/host"
import { Provider } from "@opencode/core/provider"
import { ProviderPlugins } from "@opencode/core/plugin/provider"
import { DigitalOceanPlugin } from "@opencode/core/plugin/provider/digitalocean"
import { inheritedClients, oauthClients } from "@opencode/core/plugin/provider/oauth-clients"
import { drain } from "../lib/clock"
import { testEffect } from "../lib/effect"
import { PluginTestLayer } from "./fixture"

const it = testEffect(PluginTestLayer)
const providerID = Provider.ID.make("digitalocean")
const integrationID = Integration.ID.make("digitalocean")
const methodID = Integration.MethodID.make("browser")

const addPlugin = Effect.fn(function* () {
  const plugin = yield* Plugin.Service
  const host = yield* PluginHost.make(plugin, "test")
  yield* DigitalOceanPlugin.effect(host)
})

const oauthCredential = Effect.fn(function* (access = "do-token", expires = 0) {
  const credentials = yield* Credential.Service
  return yield* credentials.create({
    integrationID,
    value: Credential.OAuth.make({ type: "oauth", methodID, access, refresh: "", expires }),
  })
})

const discovery = Effect.gen(function* () {
  const providers = yield* Provider.Service
  const models = yield* Model.Service
  yield* providers.transform((draft) => {
    draft.update(providerID, (provider) => {
      provider.package = "@opencode/ai/providers/openai-compatible"
      provider.settings = { baseURL: "https://inference.do-ai.run/v1" }
    })
    draft.models.update(providerID, Model.ID.make("snapshot-model"), () => {})
    draft.models.update(providerID, Model.ID.make("router:configured"), (model) => {
      model.name = "Configured router"
      model.limit.context = 256_000
    })
    draft.models.update(Provider.ID.openai, Model.ID.make("router:alpha"), () => {})
  })
  const remote: {
    status: number
    body: unknown
    requests: HttpClientRequest.HttpClientRequest[]
    gate?: Deferred.Deferred<void>
  } = {
    status: 200,
    body: { model_routers: [{ name: "alpha" }, { name: "configured" }] },
    requests: [],
  }
  const http = HttpClient.make((request) =>
    Effect.gen(function* () {
      remote.requests.push(request)
      if (remote.gate) yield* Deferred.await(remote.gate)
      return HttpClientResponse.fromWeb(request, Response.json(remote.body, { status: remote.status }))
    }),
  )
  return { models, remote, install: addPlugin().pipe(Effect.provideService(HttpClient.HttpClient, http)) }
})

const status = Effect.fn(function* (attempt: Integration.Attempt) {
  const integrations = yield* Integration.Service
  return yield* integrations.oauth
    .status({ integrationID, attemptID: attempt.attemptID })
    .pipe(
      Effect.repeat({ until: (value) => value.status !== "pending", schedule: Schedule.spaced("10 millis") }),
      Effect.timeout("3 seconds"),
    )
})

describe("DigitalOceanPlugin", () => {
  test("is registered alongside the other provider plugins", () => {
    expect(ProviderPlugins.map((item) => item.id)).toContain("opencode.provider.digitalocean")
  })

  it.effect("registers browser OAuth alongside generic key and environment methods", () =>
    Effect.gen(function* () {
      const integrations = yield* Integration.Service
      yield* integrations.transform((draft) => {
        draft.method.update({ integrationID, method: { type: "key" } })
        draft.method.update({ integrationID, method: { type: "env", names: ["DIGITALOCEAN_ACCESS_TOKEN"] } })
      })
      yield* addPlugin()
      expect((yield* integrations.get(integrationID))?.methods).toEqual([
        { type: "key" },
        { type: "env", names: ["DIGITALOCEAN_ACCESS_TOKEN"] },
        { id: methodID, type: "oauth", label: "Login with DigitalOcean" },
      ])
    }),
  )

  it.effect("loads routers for the signed-in account", () =>
    Effect.gen(function* () {
      const fixture = yield* discovery
      yield* oauthCredential()
      yield* fixture.install
      yield* drain

      expect(fixture.remote.requests).toHaveLength(1)
      expect(fixture.remote.requests[0]).toMatchObject({
        method: "GET",
        url: "https://api.digitalocean.com/v2/gen-ai/models/routers",
        headers: { authorization: "Bearer do-token", accept: "application/json", "user-agent": expect.any(String) },
      })
      expect(yield* fixture.models.get(providerID, Model.ID.make("router:alpha"))).toMatchObject({
        name: "alpha",
        family: "digitalocean-inference-routers",
        package: "@opencode/ai/providers/openai-compatible",
        settings: { baseURL: "https://inference.do-ai.run/v1" },
        capabilities: { tools: true, input: ["text"], output: ["text"] },
        limit: { context: 128_000, output: 8_192 },
      })
      expect(yield* fixture.models.get(providerID, Model.ID.make("router:configured"))).toMatchObject({
        name: "Configured router",
        limit: { context: 256_000 },
      })
    }),
  )

  it.effect("loads nothing and logs nothing at startup when the access token has expired", () =>
    Effect.gen(function* () {
      const fixture = yield* discovery
      const warnings: unknown[] = []
      yield* TestClock.adjust("1 second")
      yield* oauthCredential("do-token", 1)
      yield* fixture.install.pipe(
        Effect.provide(
          Logger.layer([
            Logger.make((entry) => {
              if (entry.logLevel === "Warn" || entry.logLevel === "Error") warnings.push(entry.message)
            }),
          ]),
        ),
      )
      yield* drain
      expect(fixture.remote.requests).toHaveLength(0)
      expect(yield* fixture.models.get(providerID, Model.ID.make("router:alpha"))).toBeUndefined()
      expect(warnings).toEqual([])
    }),
  )

  it.effect("refreshes routers in the background with the latest access token", () =>
    Effect.gen(function* () {
      const fixture = yield* discovery
      const credentials = yield* Credential.Service
      const credential = yield* oauthCredential()
      yield* fixture.install
      yield* drain
      expect(fixture.remote.requests).toHaveLength(1)

      yield* credentials.update(credential.id, {
        value: Credential.OAuth.make({ type: "oauth", methodID, access: "rotated-token", refresh: "", expires: 0 }),
      })
      yield* TestClock.adjust("10 minutes")
      yield* drain
      expect(fixture.remote.requests).toHaveLength(2)
      expect(fixture.remote.requests[1]?.headers.authorization).toBe("Bearer rotated-token")
    }),
  )

  it.effect("refreshes on every interval after a slow load", () =>
    Effect.gen(function* () {
      const fixture = yield* discovery
      yield* oauthCredential()
      yield* fixture.install
      yield* drain
      expect(fixture.remote.requests).toHaveLength(1)

      const gate = yield* Deferred.make<void>()
      fixture.remote.gate = gate
      yield* TestClock.adjust("10 minutes")
      yield* drain
      expect(fixture.remote.requests).toHaveLength(2)

      // The second load takes five seconds, so it is delivered just after the tick that started it.
      yield* TestClock.adjust("5 seconds")
      yield* Deferred.succeed(gate, undefined)
      yield* drain
      fixture.remote.gate = undefined
      expect(fixture.remote.requests).toHaveLength(2)

      yield* TestClock.adjust("10 minutes")
      yield* drain
      expect(fixture.remote.requests).toHaveLength(3)
    }),
  )

  it.effect("loads on credential changes and clears the previous account's routers", () =>
    Effect.gen(function* () {
      const fixture = yield* discovery
      const credentials = yield* Credential.Service
      yield* fixture.install
      yield* drain
      expect(fixture.remote.requests).toHaveLength(0)

      yield* oauthCredential()
      yield* drain
      expect(yield* fixture.models.get(providerID, Model.ID.make("router:alpha"))).toBeDefined()

      fixture.remote.status = 401
      const second = yield* oauthCredential("other-account")
      yield* drain
      expect(fixture.remote.requests.at(-1)?.headers.authorization).toBe("Bearer other-account")
      expect(yield* fixture.models.get(providerID, Model.ID.make("router:alpha"))).toBeUndefined()

      fixture.remote.status = 200
      fixture.remote.body = { model_routers: [{ name: "beta" }] }

      const count = fixture.remote.requests.length
      yield* credentials.create({ integrationID, value: Credential.Key.make({ type: "key", key: "do-key" }) })
      yield* drain
      expect(fixture.remote.requests).toHaveLength(count)
      expect(yield* fixture.models.get(providerID, Model.ID.make("router:beta"))).toBeUndefined()

      yield* credentials.activate(second.id)
      yield* drain
      expect(yield* fixture.models.get(providerID, Model.ID.make("router:beta"))).toBeDefined()
      yield* credentials.remove(second.id)
      yield* drain
      expect(yield* fixture.models.get(providerID, Model.ID.make("router:beta"))).toBeUndefined()
    }),
  )

  it.effect("shows a returning account's cached routers at once and refreshes them in the background", () =>
    Effect.gen(function* () {
      const fixture = yield* discovery
      const credentials = yield* Credential.Service
      const first = yield* oauthCredential()
      yield* fixture.install
      yield* drain
      fixture.remote.body = { model_routers: [{ name: "beta" }] }
      yield* oauthCredential("other-account")
      yield* drain
      const router = (name: string) => fixture.models.get(providerID, Model.ID.make(`router:${name}`))
      expect(yield* router("beta")).toBeDefined()

      fixture.remote.body = { model_routers: [{ name: "gamma" }] }
      fixture.remote.gate = yield* Deferred.make<void>()
      const count = fixture.remote.requests.length
      yield* credentials.activate(first.id)
      yield* drain
      expect(yield* router("alpha")).toBeDefined()
      expect(fixture.remote.requests).toHaveLength(count + 1)

      yield* Deferred.succeed(fixture.remote.gate, undefined)
      yield* drain
      expect(yield* router("alpha")).toBeUndefined()
      expect(yield* router("gamma")).toBeDefined()
      expect(fixture.remote.requests).toHaveLength(count + 1)
    }),
  )

  it.effect("revokes the access token when the login is removed", () =>
    Effect.gen(function* () {
      const fixture = yield* discovery
      const integrations = yield* Integration.Service
      const credentials = yield* Credential.Service
      const credential = yield* oauthCredential()
      yield* fixture.install
      yield* drain
      fixture.remote.body = {}
      yield* integrations.connection.remove(credential.id)

      const revoke = fixture.remote.requests.at(-1)
      if (!revoke) throw new Error("Expected a revoke request")
      expect(revoke).toMatchObject({
        method: "POST",
        url: "https://cloud.digitalocean.com/v1/oauth/revoke",
        headers: { authorization: "Bearer do-token", "content-type": "application/x-www-form-urlencoded" },
      })
      const body = yield* HttpClientRequest.toWeb(revoke).pipe(Effect.orDie)
      expect(Object.fromEntries(new URLSearchParams(yield* Effect.promise(() => body.text())))).toEqual({
        token: "do-token",
      })
      expect(yield* credentials.list(integrationID)).toEqual([])
    }),
  )

  const flow = Effect.fn(function* (reply: () => Response) {
    const sent: Request[] = []
    const http = HttpClient.make((request) =>
      Effect.gen(function* () {
        const web = yield* HttpClientRequest.toWeb(request).pipe(Effect.orDie)
        if (web.url.endsWith("/oauth/token")) {
          sent.push(web)
          return HttpClientResponse.fromWeb(request, reply())
        }
        return HttpClientResponse.fromWeb(request, new Response(null, { status: 503 }))
      }),
    )
    yield* addPlugin().pipe(Effect.provideService(HttpClient.HttpClient, http))
    const integrations = yield* Integration.Service
    const connect = Effect.gen(function* () {
      const attempt = yield* integrations.oauth.connect({ integrationID, methodID })
      const url = new URL(attempt.url)
      const callback = new URL(url.searchParams.get("redirect_uri") ?? "")
      callback.searchParams.set("state", url.searchParams.get("state") ?? "")
      return { attempt, url, callback }
    })
    const form = (request: Request) =>
      Effect.promise(async () => Object.fromEntries(new URLSearchParams(await request.text())))
    return { sent, integrations, connect, form }
  })
  const visit = (url: URL) => Effect.promise(() => fetch(url, { headers: { Connection: "close" } }))
  const granted = (access: string, refresh: string) => () =>
    Response.json({ access_token: access, refresh_token: refresh, expires_in: 3600, token_type: "Bearer" })

  it.live("signs in as OpenRho with a PKCE code and saves a refreshable token", () =>
    Effect.gen(function* () {
      const test = yield* flow(granted("do-token", "do-refresh"))
      const credentials = yield* Credential.Service
      const { attempt, url, callback } = yield* test.connect
      expect(url.origin + url.pathname).toBe("https://cloud.digitalocean.com/v1/oauth/authorize")
      expect(Object.fromEntries(url.searchParams)).toMatchObject({
        response_type: "code",
        client_id: oauthClients.digitalocean,
        scope: "genai:read inference:query",
        code_challenge_method: "S256",
      })
      expect(oauthClients.digitalocean).not.toBe(inheritedClients.digitalocean)
      // DigitalOcean matches a loopback redirect on any port, but on the exact path that was registered.
      expect(callback.hostname).toBe("127.0.0.1")
      expect(callback.pathname).toBe("/auth/callback")
      callback.searchParams.set("code", "auth-code")
      const now = Date.now()
      expect((yield* visit(callback)).status).toBe(200)
      expect(yield* status(attempt)).toMatchObject({ status: "complete" })
      const sent = yield* test.form(test.sent[0]!)
      expect(sent).toMatchObject({
        grant_type: "authorization_code",
        client_id: oauthClients.digitalocean,
        code: "auth-code",
        redirect_uri: url.searchParams.get("redirect_uri"),
      })
      const digest = yield* Effect.promise(() =>
        crypto.subtle.digest("SHA-256", new TextEncoder().encode(sent.code_verifier)),
      )
      expect(Buffer.from(digest).toString("base64url")).toBe(url.searchParams.get("code_challenge") ?? "")
      const saved = (yield* credentials.list(integrationID))[0]?.value
      if (saved?.type !== "oauth") throw new Error("Expected OAuth credential")
      expect(saved).toMatchObject({ methodID, access: "do-token", refresh: "do-refresh" })
      expect(saved.expires).toBeGreaterThanOrEqual(now + 3_600_000)
      expect(saved.expires).toBeLessThanOrEqual(Date.now() + 3_600_000)
    }),
  )

  const resolve = Effect.fn(function* (refresh: string) {
    const credentials = yield* Credential.Service
    const integrations = yield* Integration.Service
    const saved = yield* credentials.create({
      integrationID,
      value: Credential.OAuth.make({ type: "oauth", methodID, access: "old-token", refresh, expires: 1 }),
    })
    return yield* integrations.connection.resolve({
      type: "credential",
      method: "oauth",
      id: saved.id,
      label: saved.label,
    })
  })

  it.live("renews an expired token and keeps the rotated refresh token", () =>
    Effect.gen(function* () {
      const test = yield* flow(granted("new-token", "next-refresh"))
      expect(yield* resolve("do-refresh")).toMatchObject({ access: "new-token", refresh: "next-refresh" })
      expect(yield* test.form(test.sent[0]!)).toEqual({
        grant_type: "refresh_token",
        refresh_token: "do-refresh",
        client_id: oauthClients.digitalocean,
      })
    }),
  )

  it.live("tells someone signed in the older way, in one line, why to connect again", () =>
    Effect.gen(function* () {
      const test = yield* flow(granted("unused", "unused"))
      const error = yield* resolve("").pipe(Effect.flip)
      expect(error.message).toBe(
        "OpenRho now signs in to DigitalOcean under its own name, so this older sign-in can't be renewed. Connect DigitalOcean again.",
      )
      expect(test.sent).toHaveLength(0)
    }),
  )

  const invalid: { name: string; params: Record<string, string>; message: string }[] = [
    { name: "mismatched state", params: { state: "wrong", code: "code" }, message: "Invalid OAuth state" },
    { name: "a missing code", params: {}, message: "Missing authorization code" },
    { name: "a denial", params: { error: "access_denied", error_description: "Denied" }, message: "Denied" },
  ]
  invalid.forEach((fixture) => {
    it.live(`rejects ${fixture.name} and releases the listener`, () =>
      Effect.gen(function* () {
        const test = yield* flow(granted("unused", "unused"))
        const credentials = yield* Credential.Service
        const { attempt, callback } = yield* test.connect
        Object.entries(fixture.params).forEach(([key, value]) => callback.searchParams.set(key, value))
        expect((yield* visit(callback)).status).toBe(400)
        expect(yield* status(attempt)).toMatchObject({ status: "failed", message: fixture.message })
        expect(yield* credentials.list(integrationID)).toEqual([])
        expect(test.sent).toHaveLength(0)
      }),
    )
  })

  it.live("reports DigitalOcean's reason when it refuses the code", () =>
    Effect.gen(function* () {
      const test = yield* flow(() =>
        Response.json({ error: "invalid_request", error_description: "The grant is expired." }, { status: 401 }),
      )
      const { attempt, callback } = yield* test.connect
      callback.searchParams.set("code", "stale")
      yield* visit(callback)
      expect(yield* status(attempt)).toMatchObject({
        status: "failed",
        message: "DigitalOcean sign-in failed: The grant is expired.",
      })
    }),
  )
})
