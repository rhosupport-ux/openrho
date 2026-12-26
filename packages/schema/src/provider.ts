export * as Provider from "./provider.js"

import { Effect, Schema } from "effect"
import { Integration } from "./integration.js"
import { ProviderCompatibility } from "./model-compatibility.js"
import { optional, statics } from "./schema.js"
import { ephemeral, inventory } from "./event.js"

export const ID = Schema.String.pipe(
  Schema.brand("Provider.ID"),
  Schema.annotate({ identifier: "Provider.ID" }),
  statics((schema) => ({
    opencode: schema.make("opencode"),
    anthropic: schema.make("anthropic"),
    openai: schema.make("openai"),
    google: schema.make("google"),
    googleVertex: schema.make("google-vertex"),
    githubCopilot: schema.make("github-copilot"),
    claudeAgent: schema.make("claude-agent"),
    amazonBedrock: schema.make("amazon-bedrock"),
    azure: schema.make("azure"),
    openrouter: schema.make("openrouter"),
    mistral: schema.make("mistral"),
    gitlab: schema.make("gitlab"),
  })),
)
export type ID = typeof ID.Type

/** A provider's own free reading of an active key. Missing amounts were not told; they are never zero by default. */
export interface Balance extends Schema.Schema.Type<typeof Balance> {}
export const Balance = Schema.Struct({
  provider: ID,
  /** Credential or environment-variable identity, never the secret itself. */
  connection: Schema.String,
  left: optional(Schema.Finite),
  spent: optional(Schema.Finite),
  /** What the amounts are in when it is not US dollars, as the provider writes it (CNY). */
  currency: optional(Schema.String),
  period: optional(Schema.Literals(["month", "today"])),
  kind: Schema.Literals(["account", "key limit"]),
  at: Schema.Int,
  state: Schema.Literals(["ready", "not told", "refused", "no credit", "offline"]),
}).annotate({ identifier: "Provider.Balance" })

/** Which of the person's own keys the signed-in RHOBEAR account holds, so that one RHOBEAR key reaches them all. */
export interface OneKey extends Schema.Schema.Type<typeof OneKey> {}
export const OneKey = Schema.Struct({
  /** The account as an opaque id: a key goes only into the one it was agreed for. */
  account: Schema.String,
  /** That account's e-mail, for the sentence the person agrees to. */
  email: optional(Schema.String),
  /** False when the cloud does not tell its terms; then no key can go in. */
  readable: Schema.Boolean,
  /** What RHOBEAR takes for calls on the person's own keys; null for nothing. */
  fee: Schema.NullOr(Schema.Struct({ freeCallsPerMonth: Schema.Finite, perThousandCallsUsd: Schema.Finite })),
  providers: Schema.Array(
    Schema.Struct({
      id: ID,
      name: Schema.String,
      /** It is in the account; `tail` is all of it that is ever told again. */
      joined: Schema.Boolean,
      tail: optional(Schema.String),
      /** The key this computer uses for it. One for an address of the person's own is not the provider's to see. */
      here: Schema.Literals(["yes", "no", "own address"]),
    }),
  ),
}).annotate({ identifier: "Provider.OneKey" })

/** What to tell someone whose saved model belongs to a provider OpenRho no longer offers. */
export const retired = (providerID: string) =>
  providerID === "google-ai-plan"
    ? "OpenRho no longer offers Google AI Ultra sign-in, because Google allows it only in apps on its own list. Pick another model to go on: a Gemini API key and your other providers still work."
    : undefined

const Updated = ephemeral({ type: "provider.updated", schema: {} })
export const Event = { Updated, Definitions: inventory(Updated) }

export const Package = Schema.String
export type Package = typeof Package.Type

export const Activation = Schema.Literals(["auto", "enabled", "disabled"])
export type Activation = typeof Activation.Type

export const Compaction = Schema.Union([
  Schema.Struct({ type: Schema.Literal("summary") }),
  Schema.Struct({ type: Schema.Literal("native") }),
])
  .pipe(Schema.toTaggedUnion("type"))
  .annotate({ identifier: "Provider.Compaction" })
export type Compaction = typeof Compaction.Type

/** "websocket" on a route without a WebSocket channel warns and falls back to HTTP. */
export const Transport = Schema.Literals(["http", "websocket"]).annotate({ identifier: "Provider.Transport" })
export type Transport = typeof Transport.Type

/** Prompt-cache lifetime such as "5m", "30m", "1h" or "24h", in models.dev's duration format. */
export const CacheTTL = Schema.TemplateLiteral([Schema.Number, Schema.Literals(["ms", "s", "m", "h", "d"])])
  .check(Schema.isPattern(/^\d+(ms|s|m|h|d)$/))
  .annotate({ identifier: "Provider.CacheTTL" })
export type CacheTTL = typeof CacheTTL.Type

/** Keep-alive requests for this provider's or model's sessions; overrides the top-level `warming`. */
export const CacheWarming = Schema.Union([
  Schema.Boolean,
  Schema.Struct({
    // Settings hold JSON, so durations stay strings here; the warming plugin parses them.
    interval: Schema.Union([Schema.Literal("auto"), Schema.String])
      .pipe(optional)
      .annotate({ description: 'Duration such as "4 minutes", or "auto" (default) for 90% of the model\'s cache.ttl' }),
    duration: Schema.String.pipe(optional).annotate({ description: 'Duration such as "30 minutes"' }),
  }),
]).annotate({ identifier: "Provider.CacheWarming" })
export type CacheWarming = typeof CacheWarming.Type

/** Prompt-cache settings. `ttl` is sent to the provider as given; each provider accepts its own set. */
export const Cache = Schema.Struct({
  ttl: CacheTTL.pipe(optional),
  warming: CacheWarming.pipe(optional),
}).annotate({ identifier: "Provider.Cache" })
export type Cache = typeof Cache.Type

/** HTTP request body compression; only endpoints known to decode it should enable it. */
export const Encoding = Schema.Literals(["zstd", "gzip", "none"]).annotate({ identifier: "Provider.Encoding" })
export type Encoding = typeof Encoding.Type

const Timeout = Schema.Union([Schema.Finite, Schema.Literal(false)]).pipe(optional)

/** Client certificate for gateways that require mutual TLS. Values are PEM text; use `{file:...}` to read a file. */
export const Tls = Schema.Struct({
  cert: Schema.String.annotate({ description: "PEM client certificate, usually `{file:/path/to/client.pem}`" }),
  key: Schema.String.annotate({ description: "PEM private key, usually `{file:/path/to/client.key}`" }),
  passphrase: Schema.String.pipe(optional).annotate({ description: "Passphrase for an encrypted private key" }),
}).annotate({ identifier: "Provider.Tls" })
export type Tls = typeof Tls.Type

// The named fields are the settings OpenRho reads itself; every other key is a provider option for the provider package.
export const Settings = Schema.StructWithRest(
  Schema.Struct({
    timeout: Timeout,
    headerTimeout: Timeout,
    chunkTimeout: Timeout,
    compaction: Compaction.pipe(optional),
    cache: Cache.pipe(optional),
    transport: Transport.pipe(optional),
    encoding: Encoding.pipe(optional),
    tls: Tls.pipe(optional),
  }),
  [Schema.Record(Schema.String, Schema.Any)],
).annotate({ identifier: "Provider.Settings" })
export type Settings = typeof Settings.Type

export const Overlays = {
  settings: Settings.pipe(optional),
  headers: Schema.Record(Schema.String, Schema.String).pipe(optional),
  body: Schema.Record(Schema.String, Schema.Any).pipe(optional),
}

export interface Request extends Schema.Schema.Type<typeof Request> {}
export const Request = Schema.Struct({
  settings: Settings.pipe(Schema.withConstructorDefault(Effect.succeed({}))),
  headers: Schema.Record(Schema.String, Schema.String),
  body: Schema.Record(Schema.String, Schema.Any),
}).annotate({ identifier: "Provider.Request" })

export interface Info extends Schema.Schema.Type<typeof Info> {}
export const Info = Schema.Struct({
  id: ID,
  canonical: ID.pipe(optional),
  integrationID: Integration.ID.pipe(optional),
  name: Schema.String,
  activation: Activation,
  package: Package,
  /** Inherited by every model of this provider; model compatibility overrides individual fields. */
  compatibility: ProviderCompatibility.pipe(optional),
  ...Overlays,
  experimental: Schema.Struct({
    identity: Schema.String.pipe(optional).annotate({
      description:
        "Experimental: may change without compatibility guarantees. The configured identity whose token this provider sends, independent of integrationID.",
    }),
  }).pipe(optional),
})
  .annotate({ identifier: "Provider.Info" })
  .pipe(
    statics(() => ({
      empty: (id: ID): Info => ({ id, name: id, activation: "auto", package: "" }),
    })),
  )

/** Why a provider last refused this computer's account: it rejects the key, or the account has no credit. */
export const RefusalReason = Schema.Literals(["key", "credit"]).annotate({ identifier: "Provider.RefusalReason" })
export type RefusalReason = typeof RefusalReason.Type

export interface Refusal extends Schema.Schema.Type<typeof Refusal> {}
export const Refusal = Schema.Struct({ providerID: ID, reason: RefusalReason }).annotate({
  identifier: "Provider.Refusal",
})

/** One model at a person's own address. What the address does not say is left out. */
export interface OwnModel extends Schema.Schema.Type<typeof OwnModel> {}
export const OwnModel = Schema.Struct({
  id: Schema.NonEmptyString,
  context: optional(Schema.Int.check(Schema.isGreaterThan(0))),
  images: optional(Schema.Boolean),
  levels: optional(Schema.Array(Schema.NonEmptyString)),
  /** It is called the newer way (Responses): the old chat call refuses it tools while it thinks. */
  responses: optional(Schema.Boolean),
}).annotate({ identifier: "Provider.OwnModel" })

/**
 * One model of a provider, named by the person because its list does not have it, or taken out again. The name is all
 * that is written: the provider keeps its address, its key and its package.
 */
export interface Named extends Schema.Schema.Type<typeof Named> {}
export const Named = Schema.Struct({
  model: Schema.String.check(Schema.isPattern(/^[^\s]+$/u)),
  listed: Schema.Boolean,
}).annotate({ identifier: "Provider.Named" })

/** A provider at an address of the person's own that speaks like OpenAI. Its key goes to the key store. */
export interface Own extends Schema.Schema.Type<typeof Own> {}
export const Own = Schema.Struct({
  name: Schema.NonEmptyString,
  address: Schema.String.check(Schema.isPattern(/^https?:\/\/[^\s]+$/u)),
  headers: optional(Schema.Record(Schema.String, Schema.String)),
  /** The name of the variable that holds its key on this computer. */
  env: optional(Schema.String),
  models: Schema.Array(OwnModel).check(Schema.isMinLength(1)),
}).annotate({ identifier: "Provider.Own" })

export interface OwnQuestion extends Schema.Schema.Type<typeof OwnQuestion> {}
export const OwnQuestion = Schema.Struct({
  address: Schema.String,
  key: optional(Schema.String),
  headers: optional(Schema.Record(Schema.String, Schema.String)),
  /** A model to try when the address lists none. */
  model: optional(Schema.String),
  /** Without a key: use the one this provider has, when the address is its own. */
  providerID: optional(ID),
  /** Without a key: use the one this variable holds. */
  env: optional(Schema.String.check(Schema.isPattern(/_API_KEY$/))),
}).annotate({ identifier: "Provider.OwnQuestion" })

export interface OwnAnswer extends Schema.Schema.Type<typeof OwnAnswer> {}
export const OwnAnswer = Schema.Struct({
  /** "key": it refused the key. "address": nothing of the kind lives there. "models": it answers, but lists no models. */
  state: Schema.Literals(["ok", "key", "address", "models", "refused", "silent"]),
  status: optional(Schema.Int),
  /** The address as it is called: without what was copied along. */
  address: Schema.String,
  ms: Schema.Int,
  models: Schema.Array(OwnModel),
}).annotate({ identifier: "Provider.OwnAnswer" })
