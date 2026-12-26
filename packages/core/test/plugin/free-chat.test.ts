import { Agent } from "@openrho/core/agent"
import { Bus } from "@openrho/core/bus"
import { Config } from "@openrho/core/config"
import { Integration } from "@openrho/core/integration"
import { Location } from "@openrho/core/location"
import { Model } from "@openrho/core/model"
import { Plugin } from "@openrho/core/plugin"
import { PluginHooks } from "@openrho/core/plugin/hooks"
import { PluginHost } from "@openrho/core/plugin/host"
import { makeRhoPlugin } from "@openrho/core/plugin/provider/rhobear"
import { Provider } from "@openrho/core/provider"
import { VAULT_MARKER } from "@openrho/core/rho/oauth"
import { Session } from "@openrho/core/session"
import { Document, Event, Info } from "@openrho/schema/config"
import { AbsolutePath } from "@openrho/schema/schema"
import { SessionEvent } from "@openrho/schema/session-event"
import { expect } from "bun:test"
import { Effect, Schedule, Schema } from "effect"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { testEffect } from "../lib/effect"
import { PluginTestLayer } from "./fixture"

const it = testEffect(PluginTestLayer)

const FLASH = "deepseek-ai/DeepSeek-V4-Flash-0731"
const rhobear = Provider.ID.make("rhobear")

const named = (model: string) =>
  new Document({ type: "document", path: AbsolutePath.make("/settings.json"), info: Schema.decodeUnknownSync(Info)({ model }) })

/** Somebody signed in, with free chat and this much credit; `ses_chat` is a chat and `ses_work` is work. */
const signedIn = (account: { balanceUsd: number; own?: boolean; plan?: boolean; settings?: string }) =>
  Effect.gen(function* () {
    const home = yield* Effect.acquireRelease(
      Effect.promise(() => mkdtemp(join(tmpdir(), "rho-free-chat-"))),
      (path) => Effect.promise(() => rm(path, { recursive: true, force: true })),
    )
    const secrets = new Map<string, string>()
    const vault = {
      available: async () => null,
      get: async (id: string) => secrets.get(id) ?? null,
      probe: async (id: string) => secrets.get(id) ?? null,
      set: async (id: string, value: string) => void secrets.set(id, value),
      delete: async (id: string) => void secrets.delete(id),
    }
    const answers: Record<string, unknown> = {
      "/v1/auth/device/start": {
        code: "ABCD-2345",
        poll: "synthetic_poll_handle_12345",
        expiresAt: "2030-01-01T00:01:00Z",
      },
      "/v1/auth/device/poll": { status: "approved", token: "synthetic-session-secret" },
      "/v1/inference/keys": { id: "key-1", token: "synthetic-key", baseUrl: "https://proxy.example.test/v1" },
      "/v1/models": {
        data: [FLASH, "vendor/other"].map((id) => ({
          id,
          available: true,
          capabilities: { function_calling: true },
          reasoning_efforts: ["low", "medium", "high"],
        })),
      },
      "/v1/inference/credit": { balanceUsd: account.balanceUsd },
      "/v1/chat/free": {
        card: "ok",
        limit_tokens: 1000,
        used_tokens: 100,
        messages: 500,
        messages_left: 490,
        resets_at: "2030-02-01T00:00:00Z",
        models: [FLASH],
        pays: "free",
        pays_other: account.balanceUsd > 0 ? "credit" : null,
      },
      "/v1/plans/status": { credits: null },
    }
    const send = async (input: string | URL | Request) => {
      const body = answers[new URL(String(input)).pathname]
      return body ? Response.json(body) : new Response("", { status: 500 })
    }
    let now = Date.parse("2030-01-01T00:00:00Z")
    const host = yield* PluginHost.make(yield* Plugin.Service, "test")
    const get: typeof host.session.get = (input) =>
      host.session.get(input).pipe(
        Effect.catch(() =>
          // Only the agent is read.
          Effect.succeed({ agent: input.sessionID === "ses_chat" ? "chat" : "build" } as unknown as Session.Info),
        ),
      )
    const settings = yield* Config.Test
    const setModel = (model: string | undefined) => settings.setEntries(model ? [named(model)] : [])
    yield* setModel(account.settings)
    const known = yield* Agent.Service
    yield* known.transform((editor) =>
      editor.update(Agent.ID.make("chat"), (agent) => {
        agent.mode = "primary"
        if (account.own) agent.model = { providerID: "mine", id: "own-model" } as never
      }),
    )
    yield* makeRhoPlugin({
      home,
      vault,
      label: "Studio",
      send,
      now: () => now,
      sleep: async (ms: number) => void (now += ms),
    }).effect({ ...host, session: { ...host.session, get } })

    const integrations = yield* Integration.Service
    const integrationID = Integration.ID.make("rhobear")
    yield* integrations.oauth.connect({
      integrationID,
      methodID: Integration.MethodID.make("device"),
      answer: { cloud: "https://cloud.example.test", email: "person@example.test" },
    })
    const providers = yield* Provider.Service
    yield* providers.snapshot().pipe(
      Effect.repeat({
        until: (value) => !!value.records.get(rhobear)?.models.size,
        schedule: Schedule.spaced("10 millis"),
        times: 200,
      }),
    )
    const hooks = yield* PluginHooks.Service
    const agents = yield* Agent.Service

    const request = (
      from: { agent: string; model?: string; session?: string; kind?: "primary" | "title" | "compaction"; token?: string },
    ) =>
      hooks.trigger("session", "http.request", {
        sessionID: Session.ID.make(from.session ?? "ses_chat"),
        agent: Agent.ID.make(from.agent),
        model: Model.Ref.make({ providerID: rhobear, id: Model.ID.make(from.model ?? FLASH) }),
        kind: from.kind ?? "primary",
        request: new Request("https://proxy.example.test/v1/chat/completions", {
          method: "POST",
          headers: { authorization: `Bearer ${from.token ?? VAULT_MARKER}` },
          body: "{}",
        }),
        response: undefined,
      })

    const bus = yield* Bus.Service

    return {
      setModel: (model: string | undefined) =>
        setModel(model).pipe(Effect.andThen(bus.publish(Event.Updated, {})), Effect.asVoid),
      /** The chat shows this answer as the reason its summary failed. */
      summaryFailed: (body: string) =>
        bus.publish(SessionEvent.Compaction.Failed, {
          sessionID: Session.ID.make("ses_chat"),
          reason: "auto",
          error: { type: "provider.rho-free-chat", message: "refused", response: { body } },
        }),
      usedUp: () =>
        void (answers["/v1/chat/free"] = {
          ...(answers["/v1/chat/free"] as object),
          messages_left: 0,
          used_tokens: 5_000_000,
          pays: account.plan ? "plan" : account.balanceUsd > 0 ? "credit" : null,
        }),
      startsWith: agents.select(Agent.ID.make("chat")).pipe(Effect.map((agent) => agent.info?.model)),
      free: (from: Parameters<typeof request>[0]) =>
        request(from).pipe(Effect.map((event) => event.request.headers.get("x-rho-chat"))),
      refused: (from: Parameters<typeof request>[0], status: number, error: unknown) =>
        Effect.gen(function* () {
          const { request: sent, ...scope } = yield* request(from)
          const event = yield* hooks.trigger("session", "http.response", {
            ...scope,
            request: sent,
            response: Response.json({ error }, { status, headers: { "retry-after": "7" } }),
          })
          return {
            status: event.response.status,
            wait: event.response.headers.get("retry-after"),
            body: yield* Effect.promise(() => event.response.text()),
          }
        }),
    }
  })

it.live("only a chat says how it wants to be paid, and only on the account's key", () =>
  Effect.gen(function* () {
    const { free } = yield* signedIn({ balanceUsd: 0 })

    expect(yield* free({ agent: "chat" })).toBe("free")
    // The title of a chat belongs to the chat.
    expect(yield* free({ agent: "title", kind: "title" })).toBe("free")
    expect(yield* free({ agent: "chat", model: "vendor/other" })).toBe("auto")
    expect(yield* free({ agent: "build", session: "ses_work" })).toBeNull()
    expect(yield* free({ agent: "title", kind: "title", session: "ses_work" })).toBeNull()
    expect(yield* free({ agent: "chat", token: "a-key-of-their-own" })).toBeNull()
  }),
)

it.live("a new chat starts on the first free model, thinking briefly, unless the person set their own", () =>
  Effect.gen(function* () {
    const { startsWith } = yield* signedIn({ balanceUsd: 0 })

    expect(yield* startsWith).toMatchObject({ providerID: "rhobear", id: FLASH, variant: "low" })
  }),
)

it.live("a model of one's own for Chat stays", () =>
  Effect.gen(function* () {
    const { startsWith } = yield* signedIn({ balanceUsd: 0, own: true })

    expect(yield* startsWith).toMatchObject({ providerID: "mine", id: "own-model" })
  }),
)

it.live("the model named in the settings comes before the free one, also when it is named later", () =>
  Effect.gen(function* () {
    const { setModel, startsWith } = yield* signedIn({ balanceUsd: 5, settings: "mine/own-model" })
    const becomes = (free: boolean) =>
      startsWith.pipe(
        Effect.repeat({ until: (model) => !!model === free, schedule: Schedule.spaced("10 millis"), times: 200 }),
      )

    // Nothing is set on the chat agent, so the app and automations go on to the settings' model.
    expect(yield* startsWith).toBeUndefined()
    yield* setModel(undefined)
    expect(yield* becomes(true)).toMatchObject({ providerID: "rhobear", id: FLASH })
    yield* setModel("mine/own-model")
    expect(yield* becomes(false)).toBeUndefined()
  }),
)

it.live("a summary refused at the month's end can be tried again once the chat has said so", () =>
  Effect.gen(function* () {
    const { free, refused, summaryFailed, usedUp } = yield* signedIn({ balanceUsd: 5 })
    const sessions = yield* Session.Service
    yield* sessions.create({
      id: Session.ID.make("ses_chat"),
      agent: Agent.ID.make("chat"),
      location: { directory: (yield* Location.Service).directory },
    })
    const summary = { agent: "compaction", kind: "compaction" } as const
    const becomes = (asks: string) =>
      free(summary).pipe(
        Effect.repeat({ until: (value) => value === asks, schedule: Schedule.spaced("10 millis"), times: 200 }),
      )

    usedUp()
    const { body } = yield* refused(summary, 402, "free_chat_used_up")
    expect(body).toContain("From here on your credit pays")
    // Written ahead in the background: nobody saw that one, so credit does not pay yet.
    expect(yield* free(summary)).toBe("free")

    // Another reason says nothing about who pays.
    yield* summaryFailed((yield* refused(summary, 429, "slow_down")).body)
    yield* Effect.sleep("50 millis")
    expect(yield* free(summary)).toBe("free")

    yield* summaryFailed(body)
    expect(yield* becomes("auto")).toBe("auto")
    expect(yield* free({ agent: "chat" })).toBe("auto")
  }),
)

it.live("credit never takes over silently: the chat says it once, then credit pays", () =>
  Effect.gen(function* () {
    const { free, refused, usedUp } = yield* signedIn({ balanceUsd: 5 })
    const chat = { agent: "chat" }

    expect((yield* refused(chat, 402, "free_chat_card_needed")).body).toContain("once your card is checked")
    expect((yield* refused(chat, 402, "free_context_too_long")).body).toContain("This chat is full")
    expect(yield* refused(chat, 429, "slow_down")).toMatchObject({ status: 429, wait: "7" })
    // Said as a refusal for good, for the engine asks again after a 409.
    expect(yield* refused(chat, 409, "free_chat_card_needed")).toMatchObject({
      status: 402,
      body: expect.stringContaining("once your card is checked"),
    })
    expect(yield* free(chat)).toBe("free")

    usedUp()
    // Nobody reads a title's refusal, so that did not say it.
    yield* refused({ agent: "title", kind: "title" }, 402, "free_chat_used_up")
    expect(yield* free(chat)).toBe("free")

    const used = yield* refused(chat, 402, { code: "free_chat_used_up" })
    expect(used.status).toBe(402)
    expect(used.body).toContain("From here on your credit pays")
    expect(used.body).not.toContain("balance has run out")
    expect(yield* free(chat)).toBe("auto")

    // Outside free chat the old sentence stays.
    expect((yield* refused({ agent: "build", session: "ses_work" }, 402, "free_chat_used_up")).body).toContain(
      "balance has run out",
    )
    // A chat on a paid model that nobody can pay is about credit, too.
    expect((yield* refused({ ...chat, model: "vendor/other" }, 402, { code: "insufficient_credit" })).body).toContain(
      "balance has run out",
    )
  }),
)

it.live("a plan takes over after the free month, and that is said once too", () =>
  Effect.gen(function* () {
    const { free, refused, usedUp } = yield* signedIn({ balanceUsd: 0, plan: true })
    const chat = { agent: "chat" }

    expect(yield* free(chat)).toBe("free")
    usedUp()
    expect((yield* refused(chat, 402, "free_chat_used_up")).body).toContain("From here on your plan pays")
    expect(yield* free(chat)).toBe("auto")
  }),
)

it.live("a picture for a free model that cannot see is said as that, not as money", () =>
  Effect.gen(function* () {
    const { refused } = yield* signedIn({ balanceUsd: 5 })
    const answer = yield* refused({ agent: "chat" }, 400, "free_chat_model")

    expect(answer.status).toBe(400)
    expect(answer.body).toContain("cannot look at pictures")
  }),
)

it.live("without credit nothing is said about credit", () =>
  Effect.gen(function* () {
    const { free, refused, usedUp } = yield* signedIn({ balanceUsd: 0 })
    usedUp()

    expect((yield* refused({ agent: "chat" }, 402, "free_chat_used_up")).body).not.toContain("credit pays")
    expect(yield* free({ agent: "chat" })).toBe("free")
  }),
)
