import type { IntegrationOAuthMethodRegistration } from "@openrho/plugin/effect/integration"
import { define } from "@openrho/plugin/effect/plugin"
import type { SessionRequest } from "@openrho/plugin/effect/session"
import { Effect, Option, Schema, Semaphore } from "effect"
import { App } from "../../app.js"
import { Credential } from "../../credential.js"
import { Integration } from "../../integration.js"
import { Provider } from "../../provider.js"
import { SessionAffinity } from "../../session/affinity.js"
import type { PluginInternal } from "../internal.js"
import { configuredSettings } from "./configured.js"
import { storedCredential } from "./credential-settings.js"
import { OpenAISubscriptionModels } from "./openai-subscription-models.js"
import { ProviderRefresh } from "./refresh.js"

const clientID = "app_EMoamEEZ73f0CkXaXp7hrann"
const issuer = "https://auth.openai.com"
const codexBaseURL = "https://chatgpt.com/backend-api/codex"
const browserMethodID = Integration.MethodID.make("chatgpt-browser")
const headlessMethodID = Integration.MethodID.make("chatgpt-headless")
// Used when the catalog has no Codex list: Codex rejects gpt-5.5 and older models, including gpt-5.3-codex-spark,
// for ChatGPT accounts.
const codexDisallowed = new Set(["gpt-5.6"])
// The image models the Codex client generates and edits with on the Codex login.
const codexImageModels = new Set(["gpt-image-2"])

type TokenResponse = {
  id_token: string
  access_token: string
  refresh_token: string
  expires_in?: number
}

const Claims = Schema.fromJsonString(
  Schema.Struct({
    email: Schema.optional(Schema.String),
    chatgpt_account_id: Schema.optional(Schema.String),
    organizations: Schema.optional(Schema.Array(Schema.Struct({ id: Schema.String }))),
    "https://api.openai.com/auth": Schema.optional(
      Schema.Struct({ chatgpt_account_id: Schema.optional(Schema.String) }),
    ),
  }),
)
const decodeClaims = Schema.decodeUnknownOption(Claims)

// The two ways that signed in as the Codex CLI, with its client ID. Nobody signs in by them any more: ChatGPT's own
// "Sign in with ChatGPT" under our name is in chatgpt.ts. Sign-ins saved this way keep refreshing.
const retired = (
  id: Integration.MethodID,
  label: string,
  app: App.Info,
  ended: (token: string) => Effect.Effect<void>,
) =>
  ({
    integrationID: Integration.ID.make("openai"),
    method: { id, type: "oauth", label },
    retired: true,
    authorize: () => Effect.fail(new Error("This way of signing in has ended. Sign in the new way.")),
    refresh: (value) =>
      refresh(id, value, app).pipe(
        Effect.tapError((error) => (error instanceof SignInEnded ? ended(value.refresh) : Effect.void)),
      ),
    same: sameAccount,
    label: email,
  }) satisfies IntegrationOAuthMethodRegistration

export const OpenAIPlugin = define({
  id: "openrho.provider.openai",
  effect: Effect.fn(function* (ctx) {
    const loading = Semaphore.makeUnsafe(1)
    let chatgpt: Credential.OAuth | undefined

    const load = Effect.fn("OpenAIPlugin.load")(function* () {
      const { credential } = yield* storedCredential(ctx, "openai")
      const previous = chatgpt
      chatgpt =
        credential?.type === "oauth" &&
        (credential.methodID === browserMethodID || credential.methodID === headlessMethodID)
          ? credential
          : undefined
      return (
        (previous === undefined) !== (chatgpt === undefined) ||
        previous?.metadata?.accountID !== chatgpt?.metadata?.accountID
      )
    })

    const credentials = yield* Credential.Service
    // OpenAI refused to renew a saved sign-in: say so on it, so the app offers a new one.
    const ended = (token: string) =>
      Effect.gen(function* () {
        const rows = yield* credentials.list(Integration.ID.make("openai"))
        yield* Effect.forEach(
          rows.filter((row) => row.value.type === "oauth" && row.value.refresh === token),
          (row) =>
            ctx.integration.connection.status({
              integrationID: Integration.ID.make("openai"),
              connection: { type: "credential", id: row.id, label: row.label, method: "oauth" },
              status: { status: "needs_auth", message: "This ChatGPT sign-in has ended. Sign in again." },
            }),
          { discard: true },
        )
      })
    yield* ctx.integration.transform((editor) => {
      editor.method.update(retired(browserMethodID, "Codex in the browser (the old way)", ctx.app, ended))
      editor.method.update(retired(headlessMethodID, "Codex device code (the old way)", ctx.app, ended))
    })
    yield* load()
    // Temporary: the Codex list from models.dev, see openai-subscription-models.ts.
    const plan = yield* OpenAISubscriptionModels.track("openai-codex", ctx.provider.reload())
    // Config applies after provider plugins, so read it here: a custom baseURL may not decode zstd.
    const configured = yield* configuredSettings(Provider.ID.openai)
    yield* ctx.provider.transform((providers) => {
      const item = providers.get(Provider.ID.openai)
      if (!item) return
      const account = chatgpt?.metadata?.accountID
      providers.update(item.provider.id, (provider) => {
        provider.settings = Provider.mergeOverlay(provider.settings, {
          transport: provider.settings?.transport ?? "websocket",
          ...(chatgpt ? { baseURL: codexBaseURL } : {}),
          // The ChatGPT backend rejects uncompressed bodies over ~1 MiB and decodes zstd.
          ...(chatgpt && configured?.baseURL === undefined ? { encoding: provider.settings?.encoding ?? "zstd" } : {}),
        })
        if (!chatgpt) return
        provider.headers = Provider.mergeHeaders(provider.headers, {
          originator: "openrho",
          "x-codex-beta-features": "remote_compaction_v2",
          ...(typeof account === "string" ? { "chatgpt-account-id": account } : {}),
        })
      })
    })
    yield* ctx.model.transform((models) => {
      for (const model of models.list(Provider.ID.openai)) {
        // ChatGPT-plan tokens only authorize codex-eligible models, and the
        // subscription covers usage, so hide the rest and zero the cost.
        models.update(model.providerID, model.id, (draft) => {
          if (!chatgpt) return
          if (plan.current) {
            if (plan.current.has(draft.id)) draft.cost = []
            else draft.enabled = false
            return
          }
          if (Schema.is(Schema.Struct({ mode: Schema.Literal("pro") }))(draft.body?.reasoning)) {
            draft.enabled = false
            return
          }
          const apiID = draft.modelID ?? draft.id
          if (draft.type === "image") {
            if (codexImageModels.has(apiID)) draft.cost = []
            else draft.enabled = false
            return
          }
          const match = apiID.match(/^gpt-(\d+)(?:\.(\d+))?/)
          const major = Number(match?.[1])
          const minor = Number(match?.[2] ?? 0)
          if (codexDisallowed.has(apiID) || !match || !(major > 5 || (major === 5 && minor > 5))) {
            draft.enabled = false
            return
          }
          draft.cost = []
        })
      }
    })
    yield* ctx.session.hook(
      "model.request",
      (evt) =>
        Effect.gen(function* () {
          if (!chatgpt) return
          if (evt.baseURL && URL.canParse(evt.baseURL) && new URL(evt.baseURL).origin === "https://api.openai.com")
            evt.baseURL = codexBaseURL
          const session = yield* ctx.session
            .get({ sessionID: evt.sessionID })
            .pipe(Effect.orElseSucceed(() => undefined))
          evt.headers.originator = "openrho"
          // ChatGPT routes its prompt cache on this header, so children share the parent's.
          evt.headers["session-id"] = session ? SessionAffinity.get(session) : evt.sessionID
        }),
      { providerID: Provider.ID.openai },
    )
    // The ChatGPT backend rejects a requested output limit, and OpenAI counts one against rate limits.
    const omitOutputLimit = (evt: SessionRequest) =>
      Effect.sync(() => {
        delete evt.options.maxTokens
      })
    for (const name of ["context", "compaction"] as const)
      yield* ctx.session.hook(name, omitOutputLimit, { providerID: Provider.ID.openai })
    yield* ProviderRefresh.onSwitch(
      "openai",
      loading.withPermit(ProviderRefresh.reloadIfChanged(load(), ctx.provider.reload())),
    )
  }),
} satisfies PluginInternal.InternalPlugin)

function headers(contentType: string, app: App.Info) {
  return { "Content-Type": contentType, "User-Agent": App.useragent(app) }
}

function refresh(methodID: Integration.MethodID, value: Pick<Credential.OAuth, "refresh" | "metadata">, app: App.Info) {
  return request<TokenResponse>(`${issuer}/oauth/token`, {
    method: "POST",
    headers: headers("application/x-www-form-urlencoded", app),
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: value.refresh,
      client_id: clientID,
    }).toString(),
  }).pipe(
    Effect.map((tokens) => {
      const next = credential(methodID, tokens)
      return Credential.OAuth.make({ ...next, metadata: next.metadata ?? value.metadata })
    }),
  )
}

class SignInEnded extends Error {}

function request<A>(url: string, init: RequestInit) {
  return Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(url, { ...init, signal })
      if (!response.ok) {
        const body = await response.text()
        if (body.includes("invalid_grant")) throw new SignInEnded("This ChatGPT sign-in has ended. Sign in again.")
        throw new Error(`Request failed: ${response.status}`)
      }
      return response.json() as Promise<A>
    },
    catch: (cause) => cause,
  })
}

function credential(methodID: Integration.MethodID, tokens: TokenResponse) {
  const accountID = extractAccountID(tokens)
  const address = claims(tokens.id_token)?.email
  return Credential.OAuth.make({
    type: "oauth",
    methodID,
    refresh: tokens.refresh_token,
    access: tokens.access_token,
    expires: Date.now() + (tokens.expires_in ?? 3600) * 1000,
    metadata:
      accountID || address
        ? { ...(accountID ? { accountID } : {}), ...(address ? { email: address } : {}) }
        : undefined,
  })
}

function extractAccountID(tokens: TokenResponse) {
  return claim(tokens.id_token) ?? claim(tokens.access_token)
}

function claims(token: string) {
  const part = token.split(".")[1]
  if (!part) return
  return Option.getOrUndefined(decodeClaims(Buffer.from(part, "base64url").toString()))
}

function claim(token: string) {
  const found = claims(token)
  return (
    found?.chatgpt_account_id ??
    found?.["https://api.openai.com/auth"]?.chatgpt_account_id ??
    found?.organizations?.[0]?.id
  )
}

function email(value: Pick<Credential.OAuth, "metadata">) {
  return typeof value.metadata?.email === "string" ? value.metadata.email : undefined
}

// Everyone in one ChatGPT workspace has its account ID, so only the address with it tells a person's login apart.
function sameAccount(saved: Credential.OAuth, renewed: Credential.OAuth) {
  return (
    email(saved) !== undefined &&
    email(saved) === email(renewed) &&
    typeof saved.metadata?.accountID === "string" &&
    saved.metadata.accountID === renewed.metadata?.accountID
  )
}
