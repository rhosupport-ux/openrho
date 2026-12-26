import { AI, ai } from "@openrho/ai/effect"
import { Integration } from "@openrho/core/integration"
import { Plugin } from "@openrho/core/plugin"
import { PluginHost } from "@openrho/core/plugin/host"
import { accountName, catalogNames, makeRhoPlugin } from "@openrho/core/plugin/provider/rhobear"
import { accountAsked } from "@openrho/core/rho/account-asked"
import { makeRhoPanels } from "@openrho/core/rho/panels"
import { VAULT_MARKER } from "@openrho/core/rho/oauth"
import { WebSearch } from "@openrho/core/websearch"
import { expect } from "bun:test"
import { Effect, Exit } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { testEffect } from "../lib/effect"
import { PluginTestLayer } from "./fixture"

const it = testEffect(PluginTestLayer)

it.effect("offers Apple, Google, GitHub, an emailed link and phone approval in the existing connect menu", () => Effect.gen(function* () {
  const plugin = yield* Plugin.Service
  const host = yield* PluginHost.make(plugin, "test")
  const vault = { available: async () => null, get: async () => null, probe: async () => null, set: async () => {}, delete: async () => {} }
  yield* makeRhoPlugin({ home: "/tmp/rho-plugin-test", vault, label: "test" }).effect(host)
  const integrations = yield* Integration.Service
  const info = yield* integrations.get(Integration.ID.make("rhobear"))
  expect(info?.name).toBe("RHOBEAR")
  expect(info?.methods.map((method) => method.type === "oauth" ? [method.id, method.label] : method.type)).toEqual([
    ["apple", "Continue with Apple"], ["google", "Continue with Google"], ["github", "Continue with GitHub"],
    ["email", "Email me a sign-in link"], ["device", "Approve on your phone"],
  ])
}))

it.live("recovers a lost key mint on OAuth retry and exposes the account's live models", () => Effect.gen(function* () {
  const { mkdtemp, rm } = yield* Effect.promise(() => import("node:fs/promises"))
  const { tmpdir } = yield* Effect.promise(() => import("node:os"))
  const { join } = yield* Effect.promise(() => import("node:path"))
  const { Provider } = yield* Effect.promise(() => import("@openrho/core/provider"))
  const { Credential } = yield* Effect.promise(() => import("@openrho/core/credential"))
  const { Schedule } = yield* Effect.promise(() => import("effect"))
  const home = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "rho-provider-test-"))), (path) => Effect.promise(() => rm(path, { recursive: true, force: true })))
  const secrets = new Map<string, string>()
  let vaultReads = 0
  const vault = { available: async () => null, get: async (id: string) => {
    vaultReads++
    return secrets.get(id) ?? null
  }, probe: async (id: string) => secrets.get(id) ?? null,
    set: async (id: string, value: string) => { secrets.set(id, value) }, delete: async (id: string) => { secrets.delete(id) } }
  let now = Date.parse("2030-01-01T00:00:00Z")
  let approvals = 0
  let mints = 0
  let lostLabel = ""
  const recovered: string[] = []
  const send = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/v1/auth/device/start")) return Response.json({ code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:01:00Z" })
    if (url.endsWith("/v1/auth/device/poll")) {
      approvals++
      return Response.json({ status: "approved", token: approvals === 1 ? "synthetic-session-secret" : "synthetic-extra-session" })
    }
    if (url.endsWith("/v1/auth/devices")) return Response.json({ devices: [{ id: "device-extra", current: true }] })
    if (url.endsWith("/v1/auth/devices/device-extra")) return Response.json({ ok: true })
    if (url.endsWith("/v1/inference/keys") && init?.method === "POST") {
      mints++
      if (mints === 1) {
        lostLabel = JSON.parse(String(init.body)).label
        throw new TypeError("connection lost after key creation")
      }
      return Response.json({ id: "key-2", token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" })
    }
    if (url.endsWith("/v1/inference/keys") && init?.method === "GET") return Response.json({ keys: [{ id: "key-lost", label: lostLabel }] })
    if (url.endsWith("/v1/inference/keys/key-lost") && init?.method === "DELETE") {
      recovered.push("key-lost")
      return Response.json({ ok: true })
    }
    if (url.endsWith("/v1/models?protocols=responses&protocols=messages")) return Response.json({ data: [
      { id: "vendor/model-a", label: "Model A", available: true, context_length: 131072, reasoning_efforts: ["low", "xhigh"], recommended_effort: "low", capabilities: { vision: true, function_calling: true } },
      { id: "vendor/model-b", available: true, capabilities: { function_calling: true } },
    ] })
    if (url.endsWith("/v1/inference/credit")) return Response.json({ balanceUsd: 4.2 })
    if (url.endsWith("/v1/inference/models")) return Response.json({ models: [{ id: "vendor/model-b", name: "Model B", inputPerM: 0.5, outputPerM: 1.5 }] })
    throw new Error(`unexpected request: ${init?.method} ${url}`)
  }
  const plugin = yield* Plugin.Service
  const host = yield* PluginHost.make(plugin, "test")
  yield* makeRhoPlugin({ home, vault, label: "Studio", send, now: () => now, sleep: async (ms: number) => { now += ms } }).effect(host)
  const integrations = yield* Integration.Service
  const integrationID = Integration.ID.make("rhobear")
  const first = yield* integrations.oauth.connect({ integrationID, methodID: Integration.MethodID.make("device"), answer: { cloud: "https://example.test", email: "person@example.test" } })
  const failed = yield* integrations.oauth.status({ integrationID, attemptID: first.attemptID }).pipe(
    Effect.repeat({ until: (value) => value.status !== "pending", schedule: Schedule.spaced("10 millis"), times: 100 }),
  )
  expect(failed.status).toBe("failed")
  expect(failed.status === "failed" ? failed.message : "").toContain("connection lost")
  const second = yield* integrations.oauth.connect({ integrationID, methodID: Integration.MethodID.make("device"), answer: { cloud: "https://example.test", email: "person@example.test" } })
  const status = yield* integrations.oauth.status({ integrationID, attemptID: second.attemptID }).pipe(
    Effect.repeat({ until: (value) => value.status !== "pending", schedule: Schedule.spaced("10 millis"), times: 100 }),
  )
  expect(status.status).toBe("complete")
  expect(mints).toBe(2)
  expect(recovered).toEqual(["key-lost"])
  const credentials = yield* Credential.Service
  const stored = yield* credentials.list(integrationID)
  expect(JSON.stringify(stored)).not.toContain("synthetic-session-secret")
  expect(JSON.stringify(stored)).not.toContain("synthetic-inference-key")
  const { Model } = yield* Effect.promise(() => import("@openrho/core/model"))
  const providers = yield* Provider.Service
  const snapshot = yield* providers.snapshot().pipe(
    Effect.repeat({ until: (value) => !!value.records.get(Provider.ID.make("rhobear"))?.models.size, schedule: Schedule.spaced("10 millis"), times: 100 }),
  )
  expect(snapshot.records.get(Provider.ID.make("rhobear"))!.models.has(Model.ID.make("vendor/model-a"))).toBe(true)
  expect(snapshot.records.get(Provider.ID.make("rhobear"))!.provider.name).toBe("RHOBEAR · $4.20 left")
  // A model the proxy sends without a label shows the catalog's name, never its raw id.
  expect([...snapshot.records.get(Provider.ID.make("rhobear"))!.models.values()].map((model) => model.name)).toEqual(["Model A", "Model B"])
  // The catalog's retail price per 1M tokens; a model it does not price has none rather than a made-up one.
  expect([...snapshot.records.get(Provider.ID.make("rhobear"))!.models.values()].map((model) => model.cost.map((cost): number[] => [cost.input, cost.output, cost.cache.read]))).toEqual([
    [],
    [[0.5, 1.5, 0]],
  ])
  // The built-in OpenAI-compatible entrypoint, never an npm package to install: that install fails and no RHOBEAR model runs.
  const record = snapshot.records.get(Provider.ID.make("rhobear"))!
  expect(record.provider.package).toBe("@openrho/ai/providers/openai-compatible")
  // What the cloud says of a model, and nothing where it says nothing. An output limit would go out as a cap.
  expect([...record.models.values()].map((model) => ({ limit: model.limit, levels: model.variants, settings: model.settings, defaultVariant: model.defaultVariant }))).toEqual([
    {
      limit: { context: 131072, output: 0 },
      levels: [
        { id: Model.VariantID.make("low"), settings: { reasoningEffort: "low" } },
        { id: Model.VariantID.make("xhigh"), settings: { reasoningEffort: "xhigh" } },
      ],
      // Nobody chose a level: the maker's own.
      settings: { reasoningEffort: "low" },
      defaultVariant: Model.VariantID.make("low"),
    },
    { limit: { context: 0, output: 0 }, levels: [], settings: undefined, defaultVariant: undefined },
  ])
  expect([...record.models.values()].map((model) => model.package)).toEqual([
    "@openrho/ai/providers/openai-compatible",
    "@openrho/ai/providers/openai-compatible",
  ])

  const { PluginHooks } = yield* Effect.promise(() => import("@openrho/core/plugin/hooks"))
  const { Agent } = yield* Effect.promise(() => import("@openrho/core/agent"))
  const { Session } = yield* Effect.promise(() => import("@openrho/core/session"))
  const hooks = yield* PluginHooks.Service
  const sdk = yield* Provider.loadPackage(record.provider.package!)
  const id = Model.ID.make("vendor/model-a")
  const model = sdk.model(id, { ...record.provider.settings, apiKey: VAULT_MARKER })
  const scope = {
    sessionID: Session.ID.make("ses_rho"),
    agent: Agent.ID.make("build"),
    model: Model.Ref.make({ providerID: Provider.ID.make("rhobear"), id }),
    kind: "primary" as const,
  }
  let requests = 0
  const generate = ai.generate({ model, prompt: "Say hello" }, {
    http: (request) => Effect.gen(function* () {
      const event = yield* hooks.trigger("session", "http.request", {
        ...scope, request: yield* HttpClientRequest.toWeb(request), response: undefined,
      })
      expect(event.request.url).toBe("https://proxy.example.test/v1/chat/completions")
      expect(event.request.headers.get("authorization") === "Bearer synthetic-inference-key").toBe(true)
      requests++
      const chunk = { id: "fixture", object: "chat.completion.chunk", model: id, created: 1,
        choices: [{ index: 0, delta: { content: "Hello" }, finish_reason: "stop" }] }
      return HttpClientResponse.fromWeb(request, new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, {
        headers: { "content-type": "text/event-stream" },
      }))
    }),
  }).pipe(Effect.provide(AI.fetchLayer))
  const discoveredReads = vaultReads
  for (let call = 0; call < 2; call++) {
    expect((yield* generate).message.content).toContainEqual({ type: "text", text: "Hello" })
  }
  expect(vaultReads).toBe(discoveredReads)
  yield* Effect.promise(() => rm(join(home, "inference.json")))
  expect(Exit.isFailure(yield* Effect.exit(generate))).toBe(true)
  expect(requests).toBe(2)
}))

// A slow computer's credential store can miss its deadline right after a sign-in, and the cloud can drop one request.
it.live("shows the account's models although the first reads after the sign-in fail", () => Effect.gen(function* () {
  const { mkdtemp, rm } = yield* Effect.promise(() => import("node:fs/promises"))
  const { tmpdir } = yield* Effect.promise(() => import("node:os"))
  const { join } = yield* Effect.promise(() => import("node:path"))
  const { Provider } = yield* Effect.promise(() => import("@openrho/core/provider"))
  const { VaultUnavailable } = yield* Effect.promise(() => import("@openrho/core/rho/credential-vault"))
  const { Schedule } = yield* Effect.promise(() => import("effect"))
  const home = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "rho-provider-slow-"))), (path) => Effect.promise(() => rm(path, { recursive: true, force: true })))
  const secrets = new Map<string, string>()
  let keyKept = false
  let slowReads = 0
  let down = false
  let plan: { left: number } | null = null
  let droppedLists = 0
  const vault = { available: async () => null, get: async (id: string) => {
    if (down) throw new VaultUnavailable("powershell.exe did not answer")
    // The key's own read-back belongs to the sign-in; what follows is the model list's.
    if (keyKept && slowReads < 7) { slowReads++; throw new VaultUnavailable("powershell.exe did not answer") }
    return secrets.get(id) ?? null
  }, probe: async (id: string) => secrets.get(id) ?? null,
    set: async (id: string, value: string) => { secrets.set(id, value) }, delete: async (id: string) => { secrets.delete(id) } }
  const send = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/v1/auth/device/start")) return Response.json({ code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:01:00Z" })
    if (url.endsWith("/v1/auth/device/poll")) return Response.json({ status: "approved", token: "synthetic-session-secret" })
    if (url.endsWith("/v1/inference/keys") && init?.method === "POST") return Response.json({ id: "key-1", token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" })
    if (url.endsWith("/v1/models?protocols=responses&protocols=messages")) {
      if (droppedLists < 1) { droppedLists++; throw new TypeError("fetch failed") }
      return Response.json({ data: [{ id: "vendor/model-a", label: "Model A", available: true, capabilities: { function_calling: true } }] })
    }
    if (url.endsWith("/v1/inference/credit")) return Response.json({ balanceUsd: 0 })
    if (url.endsWith("/v1/plans/status")) return Response.json({ active: !!plan, credits: plan, walletAfterPlan: false })
    if (url.endsWith("/v1/inference/models")) return Response.json({ models: [] })
    throw new Error(`unexpected request: ${init?.method} ${url}`)
  }
  const plugin = yield* Plugin.Service
  const host = yield* PluginHost.make(plugin, "test")
  let now = Date.parse("2030-01-01T00:00:00Z")
  const rho = makeRhoPlugin({ home, vault, label: "Studio", send, retryMs: 5, now: () => now, sleep: async (ms: number) => { now += ms } })
  yield* rho.effect(host)
  const integrations = yield* Integration.Service
  const integrationID = Integration.ID.make("rhobear")
  const attempt = yield* integrations.oauth.connect({ integrationID, methodID: Integration.MethodID.make("device"), answer: { cloud: "https://example.test", email: "person@example.test" } })
  const status = yield* integrations.oauth.status({ integrationID, attemptID: attempt.attemptID }).pipe(
    Effect.tap((value) => Effect.sync(() => { if (value.status !== "pending") keyKept = true })),
    Effect.repeat({ until: (value) => value.status !== "pending", schedule: Schedule.spaced("1 millis"), times: 1000 }),
  )
  expect(status.status).toBe("complete")
  const providers = yield* Provider.Service
  const snapshot = yield* providers.snapshot().pipe(
    Effect.repeat({ until: (value) => !!value.records.get(Provider.ID.make("rhobear"))?.models.size, schedule: Schedule.spaced("10 millis"), times: 200 }),
  )
  expect(droppedLists).toBe(1)
  const rhobear = (value: typeof snapshot) => value.records.get(Provider.ID.make("rhobear"))
  expect(rhobear(snapshot)?.models.size).toBe(1)
  expect(rhobear(snapshot)?.provider.name).toBe("RHOBEAR · $0.00 left")

  // They buy a plan while the app is open: asking for the account shows it, without waiting for the ten-minute read.
  plan = { left: 2950.4 }
  accountAsked()
  const bought = yield* providers.snapshot().pipe(
    Effect.repeat({ until: (value) => rhobear(value)?.provider.name !== "RHOBEAR · $0.00 left", schedule: Schedule.spaced("10 millis"), times: 200 }),
  )
  expect(rhobear(bought)?.provider.name).toBe("RHOBEAR · 2,950 plan credits left")

  // From here every read fails. The list that was good stays, also for a folder opened now.
  down = true
  accountAsked()
  yield* Effect.sleep("60 millis")
  expect(rhobear(yield* providers.snapshot())?.models.size).toBe(1)
  yield* providers.transform((editor) => editor.remove(Provider.ID.make("rhobear"))).pipe(Effect.ignore)
  yield* rho.effect(yield* PluginHost.make(plugin, "second-folder"))
  const opened = yield* providers.snapshot()
  expect(rhobear(opened)?.models.size).toBe(1)
  expect(rhobear(opened)?.provider.name).toBe("RHOBEAR · 2,950 plan credits left")
}))

// "Sign in again" hangs on this.
it.live("the account says when the cloud refused its models, until they are here", () => Effect.gen(function* () {
  const { mkdtemp, rm } = yield* Effect.promise(() => import("node:fs/promises"))
  const { tmpdir } = yield* Effect.promise(() => import("node:os"))
  const { join } = yield* Effect.promise(() => import("node:path"))
  const { Schedule } = yield* Effect.promise(() => import("effect"))
  const home = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "rho-provider-refused-"))), (path) => Effect.promise(() => rm(path, { recursive: true, force: true })))
  const secrets = new Map<string, string>()
  let refuses = true
  const vault = { available: async () => null, get: async (id: string) => secrets.get(id) ?? null, probe: async (id: string) => secrets.get(id) ?? null,
    set: async (id: string, value: string) => { secrets.set(id, value) }, delete: async (id: string) => { secrets.delete(id) } }
  const send = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/v1/auth/device/start")) return Response.json({ code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:01:00Z" })
    if (url.endsWith("/v1/auth/device/poll")) return Response.json({ status: "approved", token: "synthetic-session-secret" })
    if (url.endsWith("/v1/inference/keys") && init?.method === "POST") return Response.json({ id: "key-1", token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" })
    if (url.endsWith("/v1/models?protocols=responses&protocols=messages"))
      return refuses ? new Response("", { status: 500 }) : Response.json({ data: [{ id: "vendor/model-a", label: "Model A", available: true, capabilities: { function_calling: true } }] })
    return new Response("", { status: 500 })
  }
  const plugin = yield* Plugin.Service
  let now = Date.parse("2030-01-01T00:00:00Z")
  yield* makeRhoPlugin({ home, vault, label: "Studio", send, retryMs: 5, now: () => now, sleep: async (ms: number) => { now += ms } }).effect(yield* PluginHost.make(plugin, "test"))
  const integrations = yield* Integration.Service
  const integrationID = Integration.ID.make("rhobear")
  const account = Effect.promise(() => makeRhoPanels({ home, vault }).account())
  const until = <A, E, R>(read: Effect.Effect<A, E, R>, done: (value: A) => boolean) =>
    read.pipe(Effect.repeat({ until: done, schedule: Schedule.spaced("5 millis"), times: 400 }))
  const attempt = yield* integrations.oauth.connect({ integrationID, methodID: Integration.MethodID.make("device"), answer: { cloud: "https://example.test", email: "person@example.test" } })
  yield* until(integrations.oauth.status({ integrationID, attemptID: attempt.attemptID }), (value) => value.status !== "pending")
  expect(yield* until(account, (who) => !!who && "modelsFailed" in who)).toEqual({ email: "person@example.test", modelsFailed: true })

  refuses = false
  expect(yield* until(account, (who) => !!who && !("modelsFailed" in who))).toEqual({ email: "person@example.test" })
}))

it.live("a read that fails after another account signed in says nothing about that account", () => Effect.gen(function* () {
  const { mkdtemp, rm } = yield* Effect.promise(() => import("node:fs/promises"))
  const { tmpdir } = yield* Effect.promise(() => import("node:os"))
  const { join } = yield* Effect.promise(() => import("node:path"))
  const { Schedule } = yield* Effect.promise(() => import("effect"))
  const home = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "rho-provider-refused-"))), (path) => Effect.promise(() => rm(path, { recursive: true, force: true })))
  const secrets = new Map<string, string>()
  const listing = Promise.withResolvers<void>()
  const answer = Promise.withResolvers<Response>()
  const vault = { available: async () => null, get: async (id: string) => secrets.get(id) ?? null, probe: async (id: string) => secrets.get(id) ?? null,
    set: async (id: string, value: string) => { secrets.set(id, value) }, delete: async (id: string) => { secrets.delete(id) } }
  const send = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/v1/auth/device/start")) return Response.json({ code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:01:00Z" })
    if (url.endsWith("/v1/auth/device/poll")) return Response.json({ status: "approved", token: "synthetic-session-secret" })
    if (url.endsWith("/v1/inference/keys") && init?.method === "POST") return Response.json({ id: "key-1", token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" })
    if (url.endsWith("/v1/models?protocols=responses&protocols=messages")) {
      listing.resolve()
      return answer.promise
    }
    return new Response("", { status: 500 })
  }
  const plugin = yield* Plugin.Service
  let now = Date.parse("2030-01-01T00:00:00Z")
  yield* makeRhoPlugin({ home, vault, label: "Studio", send, retryMs: 5, now: () => now, sleep: async (ms: number) => { now += ms } }).effect(yield* PluginHost.make(plugin, "test"))
  const integrations = yield* Integration.Service
  const integrationID = Integration.ID.make("rhobear")
  const account = Effect.promise(() => makeRhoPanels({ home, vault }).account())
  const until = <A, E, R>(read: Effect.Effect<A, E, R>, done: (value: A) => boolean) =>
    read.pipe(Effect.repeat({ until: done, schedule: Schedule.spaced("5 millis"), times: 400 }))
  const attempt = yield* integrations.oauth.connect({ integrationID, methodID: Integration.MethodID.make("device"), answer: { cloud: "https://example.test", email: "person@example.test" } })
  yield* until(integrations.oauth.status({ integrationID, attemptID: attempt.attemptID }), (value) => value.status !== "pending")
  yield* Effect.promise(() => listing.promise)
  yield* Effect.promise(async () => {
    const { commitCloudCredential, forgetCloudCredential, readCloudSession } = await import("@openrho/core/rho/session")
    await forgetCloudCredential(readCloudSession(home)?.sessionId ?? null, vault, home)
    await commitCloudCredential({ url: "https://example.test", email: "other@example.test", token: "synthetic-other", signedInAt: "2030-01-01T00:00:00.000Z" }, vault, home)
  })
  answer.resolve(new Response("", { status: 500 }))
  yield* Effect.sleep("60 millis")
  expect(yield* account).toEqual({ email: "other@example.test" })
}))

// A model of the plans is answered on OpenAI's Responses API only; the cloud lists it to a reader who says it calls that.
it.live("calls a plan model on the Responses API, and passes on why the plan does not pay", () => Effect.gen(function* () {
  const { mkdtemp, rm } = yield* Effect.promise(() => import("node:fs/promises"))
  const { tmpdir } = yield* Effect.promise(() => import("node:os"))
  const { join } = yield* Effect.promise(() => import("node:path"))
  const { Provider } = yield* Effect.promise(() => import("@openrho/core/provider"))
  const { Model } = yield* Effect.promise(() => import("@openrho/core/model"))
  const { PluginHooks } = yield* Effect.promise(() => import("@openrho/core/plugin/hooks"))
  const { Agent } = yield* Effect.promise(() => import("@openrho/core/agent"))
  const { Session } = yield* Effect.promise(() => import("@openrho/core/session"))
  const { Schedule } = yield* Effect.promise(() => import("effect"))
  const home = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "rho-provider-plan-"))), (path) => Effect.promise(() => rm(path, { recursive: true, force: true })))
  const secrets = new Map<string, string>()
  const vault = { available: async () => null, get: async (id: string) => secrets.get(id) ?? null, probe: async (id: string) => secrets.get(id) ?? null,
    set: async (id: string, value: string) => { secrets.set(id, value) }, delete: async (id: string) => { secrets.delete(id) } }
  const send = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/v1/auth/device/start")) return Response.json({ code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:01:00Z" })
    if (url.endsWith("/v1/auth/device/poll")) return Response.json({ status: "approved", token: "synthetic-session-secret" })
    if (url.endsWith("/v1/inference/keys") && init?.method === "POST") return Response.json({ id: "key-1", token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" })
    if (url.endsWith("/v1/models?protocols=responses&protocols=messages")) return Response.json({ data: [
      { id: "vendor/model-a", label: "Model A", available: true, capabilities: { function_calling: true } },
      { id: "gpt-6-luna", label: "GPT-6 Luna", available: true, protocol: "responses", plan_only: true, context_length: 1050000, capabilities: { vision: true, function_calling: true, reasoning_effort: true } },
      { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", available: true, protocol: "messages", plan_only: true, context_length: 1000000, max_output_tokens: 128000, note: "Claude bills at Anthropic's API rates.", capabilities: { vision: true, function_calling: true } },
    ] })
    return new Response("", { status: 500 })
  }
  const plugin = yield* Plugin.Service
  let now = Date.parse("2030-01-01T00:00:00Z")
  yield* makeRhoPlugin({ home, vault, label: "Studio", send, retryMs: 5, now: () => now, sleep: async (ms: number) => { now += ms } }).effect(yield* PluginHost.make(plugin, "test"))
  const integrations = yield* Integration.Service
  const integrationID = Integration.ID.make("rhobear")
  yield* integrations.oauth.connect({ integrationID, methodID: Integration.MethodID.make("device"), answer: { cloud: "https://example.test", email: "person@example.test" } })
  const providers = yield* Provider.Service
  const snapshot = yield* providers.snapshot().pipe(
    Effect.repeat({ until: (value) => !!value.records.get(Provider.ID.make("rhobear"))?.models.size, schedule: Schedule.spaced("10 millis"), times: 200 }),
  )
  const record = snapshot.records.get(Provider.ID.make("rhobear"))!
  const luna = record.models.get(Model.ID.make("gpt-6-luna"))!
  // A person without a plan learns it in the model menu, before they pick it.
  expect(luna.name).toBe("GPT-6 Luna (with a plan)")
  expect(luna.package).toBe("@openrho/ai/providers/openai/responses")
  expect(record.models.get(Model.ID.make("vendor/model-a"))!.package).toBe("@openrho/ai/providers/openai-compatible")

  const hooks = yield* PluginHooks.Service
  const sdk = yield* Provider.loadPackage(luna.package!)
  const model = sdk.model(luna.id, { ...record.provider.settings, apiKey: VAULT_MARKER })
  const scope = { sessionID: Session.ID.make("ses_rho"), agent: Agent.ID.make("build"), model: Model.Ref.make({ providerID: Provider.ID.make("rhobear"), id: luna.id }), kind: "primary" as const }
  const sent: { url: string; authorization: string | null; body: unknown }[] = []
  const waits: (string | null)[] = []
  const refused = (status: number, error: string, message: string, headers: Record<string, string> = {}) => ai.generate({ model, prompt: "Say hello" }, {
    http: (request) => Effect.gen(function* () {
      const event = yield* hooks.trigger("session", "http.request", { ...scope, request: yield* HttpClientRequest.toWeb(request), response: undefined })
      sent.push({ url: event.request.url, authorization: event.request.headers.get("authorization"), body: yield* Effect.promise(() => event.request.clone().json()) })
      // The shape the cloud gives the app's own key (cloud proxy openAiError).
      const answered = yield* hooks.trigger("session", "http.response", { ...scope, request: event.request,
        response: Response.json({ error: { message, type: "invalid_request_error", code: error }, planUrl: "https://api.rhobear.ai/buy/plans", message }, { status, headers }) })
      waits.push(answered.response.headers.get("retry-after"))
      return HttpClientResponse.fromWeb(request, answered.response)
    }),
  }).pipe(Effect.provide(AI.fetchLayer), Effect.flip)

  const credits = "GPT-6 Luna is paid by your plan's credits only, and they do not cover this call. See https://api.rhobear.ai/buy/plans."
  const spent = yield* refused(402, "plan_credits_used", credits)
  expect(spent.message).toContain(credits)
  const none = "GPT-6 Luna comes with RHOBEAR plans. It isn't sold through the API. See the plans at https://api.rhobear.ai/buy/plans."
  // Not a sign-in that failed: the person is told the way to the plans.
  const outsider = yield* refused(403, "plan_only", none)
  expect(outsider.message).toContain(none)
  expect(JSON.stringify(outsider)).not.toContain("Authentication")
  // A busy maker's wait is kept, so the next try is not too soon.
  yield* refused(429, "model_unavailable", "GPT-6 Luna could not finish this answer.", { "retry-after": "7" })
  expect(waits).toEqual([null, null, "7"])
  // Claude with a plan speaks the maker's Messages API, and its refusal is no more about a balance than the others.
  const claude = record.models.get(Model.ID.make("claude-sonnet-5-5"))!
  expect(claude.name).toBe("Claude Sonnet 5.5 (with a plan)")
  expect(claude.package).toBe("@openrho/ai/providers/anthropic")
  // The Messages API must be told a longest answer: the model's whole, so nothing is cut.
  expect(claude.limit).toMatchObject({ context: 1000000, output: 128000 })
  expect(luna.limit.output).toBe(0)
  const claudeSdk = yield* Provider.loadPackage(claude.package!)
  const asked: { url: string; authorization: string | null; body: any }[] = []
  yield* ai.generate({ model: claudeSdk.model(claude.id, { ...record.provider.settings, authToken: VAULT_MARKER }), prompt: "Say hello", system: "Be short" }, {
    http: (request) => Effect.gen(function* () {
      const event = yield* hooks.trigger("session", "http.request", { ...scope, model: Model.Ref.make({ providerID: Provider.ID.make("rhobear"), id: claude.id }),
        request: yield* HttpClientRequest.toWeb(request), response: undefined })
      asked.push({ url: event.request.url, authorization: event.request.headers.get("authorization"), body: yield* Effect.promise(() => event.request.clone().json()) })
      return HttpClientResponse.fromWeb(request, Response.json({ error: { message: "stop here", type: "api_error", code: "request_refused" } }, { status: 400 }))
    }),
  }).pipe(Effect.provide(AI.fetchLayer), Effect.flip)
  expect(asked[0]).toMatchObject({ url: "https://proxy.example.test/v1/messages?beta=true", authorization: "Bearer synthetic-inference-key",
    body: { model: "claude-sonnet-5-5", stream: true } })
  // The prompt cache: the engine marks what to keep.
  expect(JSON.stringify(asked[0]!.body.system)).toContain('"cache_control":{"type":"ephemeral"}')
  const used = "Claude Sonnet 5.5 is paid by your plan's credits only, and they do not cover this call. See https://api.rhobear.ai/buy/plans."
  const chat = yield* hooks.trigger("session", "http.request", { ...scope, model: Model.Ref.make({ providerID: Provider.ID.make("rhobear"), id: claude.id }),
    request: new Request("https://proxy.example.test/v1/messages", { method: "POST" }), response: undefined })
  const answer = yield* hooks.trigger("session", "http.response", { ...scope, model: Model.Ref.make({ providerID: Provider.ID.make("rhobear"), id: claude.id }),
    request: chat.request, response: Response.json({ error: { message: used, type: "invalid_request_error", code: "plan_credits_used" }, message: used }, { status: 402 }) })
  expect(yield* Effect.promise(() => answer.response.text())).toContain(used)
  expect(sent[0]).toMatchObject({ url: "https://proxy.example.test/v1/responses", authorization: "Bearer synthetic-inference-key",
    body: { store: false, include: ["reasoning.encrypted_content"], model: "gpt-6-luna" } })
}))

// The server keeps Claude with a plan behind its own switch. Until it is on, the cloud lists no such model to any reader,
// and the app must have nothing of its own to show or to press.
it.live("shows no Claude plan model while the cloud's switch for it is off", () => Effect.gen(function* () {
  const { mkdtemp, rm } = yield* Effect.promise(() => import("node:fs/promises"))
  const { tmpdir } = yield* Effect.promise(() => import("node:os"))
  const { join } = yield* Effect.promise(() => import("node:path"))
  const { Provider } = yield* Effect.promise(() => import("@openrho/core/provider"))
  const { Schedule } = yield* Effect.promise(() => import("effect"))
  const home = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "rho-provider-unseen-"))), (path) => Effect.promise(() => rm(path, { recursive: true, force: true })))
  const secrets = new Map<string, string>()
  const vault = { available: async () => null, get: async (id: string) => secrets.get(id) ?? null, probe: async (id: string) => secrets.get(id) ?? null,
    set: async (id: string, value: string) => { secrets.set(id, value) }, delete: async (id: string) => { secrets.delete(id) } }
  const send = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/v1/auth/device/start")) return Response.json({ code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:01:00Z" })
    if (url.endsWith("/v1/auth/device/poll")) return Response.json({ status: "approved", token: "synthetic-session-secret" })
    if (url.endsWith("/v1/inference/keys") && init?.method === "POST") return Response.json({ id: "key-1", token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" })
    // What the cloud answers with the switch off, to a reader that names both protocols: GPT with a plan, no Claude.
    if (url.endsWith("/v1/models?protocols=responses&protocols=messages")) return Response.json({ data: [
      { id: "vendor/model-a", label: "Model A", available: true, capabilities: { function_calling: true } },
      { id: "gpt-6-luna", label: "GPT-6 Luna", available: true, protocol: "responses", plan_only: true, capabilities: { function_calling: true } },
    ] })
    return new Response("", { status: 500 })
  }
  const plugin = yield* Plugin.Service
  let now = Date.parse("2030-01-01T00:00:00Z")
  yield* makeRhoPlugin({ home, vault, label: "Studio", send, retryMs: 5, now: () => now, sleep: async (ms: number) => { now += ms } }).effect(yield* PluginHost.make(plugin, "test"))
  const integrations = yield* Integration.Service
  yield* integrations.oauth.connect({ integrationID: Integration.ID.make("rhobear"), methodID: Integration.MethodID.make("device"), answer: { cloud: "https://example.test", email: "person@example.test" } })
  const providers = yield* Provider.Service
  const snapshot = yield* providers.snapshot().pipe(
    Effect.repeat({ until: (value) => !!value.records.get(Provider.ID.make("rhobear"))?.models.size, schedule: Schedule.spaced("10 millis"), times: 200 }),
  )
  const shown = [...snapshot.records.values()].flatMap((record) => [...record.models.values()])
  expect(shown.map((model) => String(model.id)).toSorted()).toEqual(["gpt-6-luna", "vendor/model-a"])
  expect(shown.filter((model) => /claude/i.test(`${model.id} ${model.name}`))).toEqual([])
  expect(shown.filter((model) => model.package === "@openrho/ai/providers/anthropic")).toEqual([])
}))

it.effect("ships in the built-in provider list", () => Effect.gen(function* () {
  const { ProviderPlugins } = yield* Effect.promise(() => import("@openrho/core/plugin/provider"))
  expect(ProviderPlugins.map((item) => item.id)).toContain("rho.provider.rhobear")
}))

it.effect("turns an out-of-credit reply into a pointer to the buy page", () => Effect.gen(function* () {
  const { PluginHooks } = yield* Effect.promise(() => import("@openrho/core/plugin/hooks"))
  const { Agent } = yield* Effect.promise(() => import("@openrho/core/agent"))
  const { Session } = yield* Effect.promise(() => import("@openrho/core/session"))
  const { Model } = yield* Effect.promise(() => import("@openrho/core/model"))
  const { Provider } = yield* Effect.promise(() => import("@openrho/core/provider"))
  const plugin = yield* Plugin.Service
  const host = yield* PluginHost.make(plugin, "test")
  const vault = { available: async () => null, get: async () => null, probe: async () => null, set: async () => {}, delete: async () => {} }
  yield* makeRhoPlugin({ home: "/tmp/rho-plugin-test", vault, label: "test" }).effect(host)
  const hooks = yield* PluginHooks.Service
  const respond = (response: Response) => hooks.trigger("session", "http.response", {
    sessionID: Session.ID.make("ses_rho"),
    agent: Agent.ID.make("build"),
    model: Model.Ref.make({ providerID: Provider.ID.make("rhobear"), id: Model.ID.make("vendor/model-a") }),
    kind: "primary" as const,
    request: new Request("https://proxy.example.test/v1/chat/completions"),
    response,
  }).pipe(Effect.flatMap((event) => Effect.promise(async () => ({ status: event.response.status, body: await event.response.text() }))))
  const broke = yield* respond(Response.json({ error: { message: "insufficient credit" } }, { status: 402 }))
  expect(broke.status).toBe(402)
  expect(broke.body).toContain("https://api.rhobear.ai/buy/api")
  expect(broke.body).toContain("Your RHOBEAR balance has run out")
  const other = yield* respond(Response.json({ error: { message: "bad request" } }, { status: 400 }))
  expect(other).toEqual({ status: 400, body: JSON.stringify({ error: { message: "bad request" } }) })
}))

it.effect("the account's name says what pays next: the plan, then prepaid credit when they allowed it", () =>
  Effect.sync(() => {
    expect(accountName({ creditUsd: 0, plan: { left: 3000, walletAfterPlan: false } })).toBe("RHOBEAR · 3,000 plan credits left")
    expect(accountName({ creditUsd: 5, plan: { left: 0, walletAfterPlan: false } })).toBe("RHOBEAR · 0 plan credits left")
    expect(accountName({ creditUsd: 5, plan: { left: 0, walletAfterPlan: true } })).toBe("RHOBEAR · $5.00 left")
    expect(accountName({ creditUsd: 5, plan: null })).toBe("RHOBEAR · $5.00 left")
    expect(accountName({})).toBe("RHOBEAR")
  }))

it.effect("names models from the catalog; without one, or for a model it lacks, the proxy's label or the id", () =>
  Effect.sync(() => {
    const listed = [
      { id: "vendor/labelled", name: "Labelled by the proxy" },
      { id: "vendor/in-catalog", name: "vendor/in-catalog" },
      { id: "vendor/not-in-catalog", name: "vendor/not-in-catalog" },
    ]
    const catalog = new Map([["vendor/in-catalog", { name: "In Catalog" }], ["vendor/labelled", { name: "Catalog's own" }]])
    expect(catalogNames(listed, catalog).map((model) => model.name)).toEqual([
      "Labelled by the proxy",
      "In Catalog",
      // The catalog has no name for it: the id is all there is, and nothing is made up.
      "vendor/not-in-catalog",
    ])
    // The catalog read failed (an empty map): every model still loads, under the proxy's label or its id.
    expect(catalogNames(listed, new Map()).map((model) => model.name)).toEqual([
      "Labelled by the proxy",
      "vendor/in-catalog",
      "vendor/not-in-catalog",
    ])
  }),
)

it.effect("a catalog's short name gets the version, size and date the id says", () =>
  Effect.sync(() => {
    const id = "deepseek-ai/DeepSeek-V4-Flash-0731"
    expect(catalogNames([{ id, name: id }], new Map([[id, { name: "DeepSeek V4 Flash" }]])).map((model) => model.name)).toEqual([
      "DeepSeek V4 Flash 0731",
    ])
  }),
)

it.effect("two models that read the same after the catalog's names are put in are told apart", () =>
  Effect.sync(() => {
    const names = catalogNames(
      [
        { id: "glimmer-1.5-30b", name: "glimmer-1.5-30b" },
        { id: "glimmer-1.5-30b-fp8", name: "Glimmer 1.5 30B" },
      ],
      new Map([["glimmer-1.5-30b", { name: "Glimmer 1.5 30B" }]]),
    ).map((model) => model.name)
    expect(names).toEqual(["Glimmer 1.5 30B glimmer-1.5-30b", "Glimmer 1.5 30B fp8"])
  }),
)

it.effect("the last good names are already exact and are taken as they are", () =>
  Effect.sync(() => {
    const id = "some-model-3-x-5"
    const known = new Map([[id, { name: "Some Model 3 5" }]])
    expect(catalogNames([{ id, name: id }], known, false).map((model) => model.name)).toEqual(["Some Model 3 5"])
  }),
)

it.live("connects a Claude account through the cloud and offers its models on the OpenRho key", () => Effect.gen(function* () {
  const { mkdtemp, rm } = yield* Effect.promise(() => import("node:fs/promises"))
  const { tmpdir } = yield* Effect.promise(() => import("node:os"))
  const { join } = yield* Effect.promise(() => import("node:path"))
  const { Provider } = yield* Effect.promise(() => import("@openrho/core/provider"))
  const { Model } = yield* Effect.promise(() => import("@openrho/core/model"))
  const { Credential } = yield* Effect.promise(() => import("@openrho/core/credential"))
  const { PluginHooks } = yield* Effect.promise(() => import("@openrho/core/plugin/hooks"))
  const { Agent } = yield* Effect.promise(() => import("@openrho/core/agent"))
  const { Session } = yield* Effect.promise(() => import("@openrho/core/session"))
  const { Schedule } = yield* Effect.promise(() => import("effect"))
  const home = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "rho-claude-test-"))), (path) => Effect.promise(() => rm(path, { recursive: true, force: true })))
  const secrets = new Map<string, string>()
  const vault = { available: async () => null, get: async (id: string) => secrets.get(id) ?? null, probe: async (id: string) => secrets.get(id) ?? null,
    set: async (id: string, value: string) => { secrets.set(id, value) }, delete: async (id: string) => { secrets.delete(id) } }
  let now = Date.parse("2030-01-01T00:00:00Z")
  let linked = "not_connected"
  const minted: unknown[] = []
  const linkCalls: string[] = []
  const send = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/v1/auth/device/start")) return Response.json({ code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:01:00Z" })
    if (url.endsWith("/v1/auth/device/poll")) return Response.json({ status: "approved", token: "synthetic-session-secret" })
    if (url.endsWith("/v1/inference/keys")) { minted.push(JSON.parse(String(init?.body))); return Response.json({ id: "key-1", token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" }) }
    if (url.endsWith("/v1/models?protocols=responses&protocols=messages")) return Response.json({ data: [{ id: "vendor/model-a", label: "Model A", available: true }] })
    if (url.endsWith("/v1/inference/credit")) return Response.json({ balanceUsd: 4.2 })
    if (url.endsWith("/v1/account/claude-link")) {
      const method = init?.method ?? "GET"
      linkCalls.push(method)
      expect(new Headers(init?.headers).get("authorization")).toBe("Bearer synthetic-session-secret")
      if (method === "POST") { linked = "connected"; return Response.json({ authorizeUrl: "https://auth.claude.test/oauth/authorize?client_id=clid_x&request_uri=urn:x" }) }
      if (method === "DELETE") { linked = "not_connected"; return Response.json({ ok: true, status: "not_connected" }) }
      return Response.json({ available: true, status: linked, spendNote: "Bills to your Claude organization.",
        ...(linked === "connected" ? { models: [{ id: "claude-sonnet-test", label: "Claude Sonnet Test" }, { id: "not-claude", label: "x" }] } : {}) })
    }
    throw new Error(`unexpected request ${url}`)
  }
  const plugin = yield* Plugin.Service
  const host = yield* PluginHost.make(plugin, "test")
  yield* makeRhoPlugin({ home, vault, label: "Studio", send, now: () => now, sleep: async (ms: number) => { now += ms } }).effect(host)
  const integrations = yield* Integration.Service
  const settle = (integrationID: Integration.ID, attemptID: string) => integrations.oauth.status({ integrationID, attemptID: attemptID as never }).pipe(
    Effect.repeat({ until: (value) => value.status !== "pending", schedule: Schedule.spaced("10 millis"), times: 100 }))

  // Before RHOBEAR sign-in there is no account to link to.
  const claudeID = Integration.ID.make("claude-link")
  const info = yield* integrations.get(claudeID)
  expect(info?.name).toBe("Claude account")
  expect(info?.methods.map((method) => method.type === "oauth" ? method.label : method.type)).toEqual(["Connect Claude account"])
  expect(Exit.isFailure(yield* Effect.exit(integrations.oauth.connect({ integrationID: claudeID, methodID: Integration.MethodID.make("claude-link"), answer: {} })))).toBe(true)

  const rho = yield* integrations.oauth.connect({ integrationID: Integration.ID.make("rhobear"), methodID: Integration.MethodID.make("device"), answer: { cloud: "https://example.test", email: "person@example.test" } })
  expect((yield* settle(Integration.ID.make("rhobear"), rho.attemptID)).status).toBe("complete")
  expect(minted).toEqual([expect.objectContaining({ client: "openrho" })])

  const attempt = yield* integrations.oauth.connect({ integrationID: claudeID, methodID: Integration.MethodID.make("claude-link"), answer: {} })
  expect(attempt.url).toBe("https://auth.claude.test/oauth/authorize?client_id=clid_x&request_uri=urn:x")
  expect((yield* settle(claudeID, attempt.attemptID)).status).toBe("complete")
  const credentials = yield* Credential.Service
  expect(JSON.stringify(yield* credentials.list(claudeID))).not.toContain("synthetic-session-secret")

  const providers = yield* Provider.Service
  const claudeProvider = Provider.ID.make("claude-link")
  const snapshot = yield* providers.snapshot().pipe(
    Effect.repeat({ until: (value) => !!value.records.get(claudeProvider)?.models.size, schedule: Schedule.spaced("10 millis"), times: 200 }),
  )
  const record = snapshot.records.get(claudeProvider)!
  expect(record.provider.name).toBe("Claude")
  expect(record.provider.settings?.baseURL).toBe("https://proxy.example.test/v1")
  expect([...record.models.keys()]).toEqual([Model.ID.make("claude-sonnet-test")])

  // Its calls carry the OpenRho key to our proxy, which runs them on the link; a refusal keeps the cloud's sentence.
  const hooks = yield* PluginHooks.Service
  const scope = { sessionID: Session.ID.make("ses_rho"), agent: Agent.ID.make("build"),
    model: Model.Ref.make({ providerID: claudeProvider, id: Model.ID.make("claude-sonnet-test") }), kind: "primary" as const }
  const sent = yield* hooks.trigger("session", "http.request", { ...scope, response: undefined,
    request: new Request("https://proxy.example.test/v1/chat/completions", { method: "POST", headers: { authorization: `Bearer ${VAULT_MARKER}` } }) })
  expect(sent.request.headers.get("authorization") === "Bearer synthetic-inference-key").toBe(true)
  const capped = yield* hooks.trigger("session", "http.response", { ...scope, request: sent.request,
    response: Response.json({ error: "claude_spend_limit_reached", message: "Your Claude organization's spend limit for OpenRho is reached." }, { status: 402 }) })
  expect(capped.response.status).toBe(402)
  expect(yield* Effect.promise(() => capped.response.json())).toEqual({ error: { message: "Your Claude organization's spend limit for OpenRho is reached." } })

  // Removing the connection unlinks at Anthropic through the cloud.
  const [stored] = yield* credentials.list(claudeID)
  yield* integrations.connection.remove(stored.id)
  expect(linkCalls.at(-1)).toBe("DELETE")
  expect(linked).toBe("not_connected")
}))

it.live("keeps the Claude connection until the cloud confirms the unlink, and refuses Claude on a key made before it", () => Effect.gen(function* () {
  const { mkdtemp, rm, readFile, writeFile } = yield* Effect.promise(() => import("node:fs/promises"))
  const { tmpdir } = yield* Effect.promise(() => import("node:os"))
  const { join } = yield* Effect.promise(() => import("node:path"))
  const { Credential } = yield* Effect.promise(() => import("@openrho/core/credential"))
  const { Schedule } = yield* Effect.promise(() => import("effect"))
  const home = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "rho-claude-unlink-"))), (path) => Effect.promise(() => rm(path, { recursive: true, force: true })))
  const secrets = new Map<string, string>()
  const vault = { available: async () => null, get: async (id: string) => secrets.get(id) ?? null, probe: async (id: string) => secrets.get(id) ?? null,
    set: async (id: string, value: string) => { secrets.set(id, value) }, delete: async (id: string) => { secrets.delete(id) } }
  let now = Date.parse("2030-01-01T00:00:00Z")
  let linked = "not_connected"
  let unlinkFails = true
  const linkCalls: string[] = []
  const send = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    if (url.endsWith("/v1/auth/device/start")) return Response.json({ code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:01:00Z" })
    if (url.endsWith("/v1/auth/device/poll")) return Response.json({ status: "approved", token: "synthetic-session-secret" })
    if (url.endsWith("/v1/inference/keys")) return Response.json({ id: "key-1", token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" })
    if (url.endsWith("/v1/models?protocols=responses&protocols=messages")) return Response.json({ data: [{ id: "vendor/model-a", label: "Model A", available: true }] })
    if (url.endsWith("/v1/inference/credit")) return Response.json({ balanceUsd: 4.2 })
    if (url.endsWith("/v1/inference/models")) return Response.json({ models: [] })
    if (url.endsWith("/v1/account/claude-link")) {
      const method = init?.method ?? "GET"
      linkCalls.push(method)
      if (method === "POST") { linked = "connected"; return Response.json({ authorizeUrl: "https://auth.claude.test/oauth/authorize?client_id=clid_x&request_uri=urn:x" }) }
      if (method === "DELETE") {
        if (unlinkFails) return Response.json({ error: "unavailable" }, { status: 503 })
        linked = "not_connected"; return Response.json({ ok: true, status: "not_connected" })
      }
      return Response.json({ available: true, status: linked, spendNote: "Bills to your Claude organization.",
        ...(linked === "connected" ? { models: [{ id: "claude-sonnet-test", label: "Claude Sonnet Test" }] } : {}) })
    }
    throw new Error(`unexpected request ${url}`)
  }
  const plugin = yield* Plugin.Service
  const host = yield* PluginHost.make(plugin, "test")
  yield* makeRhoPlugin({ home, vault, label: "Studio", send, now: () => now, sleep: async (ms: number) => { now += ms } }).effect(host)
  const integrations = yield* Integration.Service
  const credentials = yield* Credential.Service
  const settle = (integrationID: Integration.ID, attemptID: string) => integrations.oauth.status({ integrationID, attemptID: attemptID as never }).pipe(
    Effect.repeat({ until: (value) => value.status !== "pending", schedule: Schedule.spaced("10 millis"), times: 100 }))
  const claudeID = Integration.ID.make("claude-link")
  const connect = integrations.oauth.connect({ integrationID: claudeID, methodID: Integration.MethodID.make("claude-link"), answer: {} })

  const rho = yield* integrations.oauth.connect({ integrationID: Integration.ID.make("rhobear"), methodID: Integration.MethodID.make("device"), answer: { cloud: "https://example.test", email: "person@example.test" } })
  expect((yield* settle(Integration.ID.make("rhobear"), rho.attemptID)).status).toBe("complete")

  // A key minted before keys were marked as OpenRho's cannot reach Claude: say how to get one, link nothing.
  const record = join(home, "inference.json")
  const marked = JSON.parse(yield* Effect.promise(() => readFile(record, "utf8")))
  expect(marked.client).toBe("openrho")
  const { client: _client, ...unmarked } = marked
  yield* Effect.promise(() => writeFile(record, JSON.stringify(unmarked)))
  const refused = yield* Effect.exit(connect)
  if (!Exit.isFailure(refused)) throw new Error("expected the Claude connect to be refused")
  const { Cause } = yield* Effect.promise(() => import("effect"))
  const shown = Cause.squash(refused.cause) as { cause?: { message?: string } }
  expect(shown.cause?.message).toContain("Sign out of RHOBEAR and sign in again")
  expect(linkCalls).toEqual([])
  yield* Effect.promise(() => writeFile(record, JSON.stringify(marked)))

  const attempt = yield* connect
  expect((yield* settle(claudeID, attempt.attemptID)).status).toBe("complete")
  const [stored] = yield* credentials.list(claudeID)

  // The cloud could not unlink: the connection stays so the user can try again.
  expect(Exit.isFailure(yield* Effect.exit(integrations.connection.remove(stored.id)))).toBe(true)
  expect(linked).toBe("connected")
  expect((yield* credentials.list(claudeID)).map((item) => item.id)).toEqual([stored.id])

  // The unlink works: only now is the local connection gone.
  unlinkFails = false
  yield* integrations.connection.remove(stored.id)
  expect(linked).toBe("not_connected")
  expect(yield* credentials.list(claudeID)).toEqual([])

  // Signed out of RHOBEAR, or into another account, there is nothing that may unlink this one: keep it.
  const again = yield* connect
  expect((yield* settle(claudeID, again.attemptID)).status).toBe("complete")
  const [kept] = yield* credentials.list(claudeID)
  if (kept.value.type !== "oauth") throw new Error("expected an OAuth credential")
  yield* credentials.update(kept.id, { value: { ...kept.value, metadata: { ...kept.value.metadata, email: "someone-else@example.test" } } })
  const before = linkCalls.length
  expect(Exit.isFailure(yield* Effect.exit(integrations.connection.remove(kept.id)))).toBe(true)
  expect(linkCalls.length).toBe(before)
  expect(linked).toBe("connected")
}))

it.effect("searches the web through RHOBEAR's own MCP with the signed-in session", () => Effect.gen(function* () {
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
                  content: [{ type: "text", text: "{}" }],
                  structuredContent: {
                    results: [{ title: "Example", url: "https://example.test", description: "A result" }],
                  },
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
  const result = yield* websearch.query({ query: "rho", providerID: WebSearch.ID.make("rhobear") })
  expect(result.results).toEqual([
    { url: "https://example.test", title: "Example", content: "A result", time: {} },
  ])
  expect(requests.map((request) => request.url)).toEqual([
    "https://cloud.example.test/mcp",
    "https://cloud.example.test/mcp",
    "https://cloud.example.test/mcp",
  ])
  expect(requests[0]?.headers.authorization).toBe("Bearer token-1")
  expect(requests[1]?.body).toEqual({ jsonrpc: "2.0", method: "notifications/initialized" })
  expect(requests[1]?.headers["mcp-session-id"]).toBe("mcp-session-1")
  expect(requests[2]?.body.params).toEqual({ name: "web.search", arguments: { query: "rho", max_results: 8 } })
  expect(requests[2]?.headers["mcp-session-id"]).toBe("mcp-session-1")
}))
