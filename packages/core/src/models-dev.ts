import {
  Cause,
  Clock,
  Context,
  Duration,
  Effect,
  Layer,
  Option,
  Result,
  Schedule,
  Schema,
  Semaphore,
  Stream,
} from "effect"
import { HttpClient, HttpClientError, HttpClientRequest, HttpClientResponse } from "effect/http"
import { ConfigProvider } from "@openrho/schema/config/provider"
import { MaxTokensField, MediaInput } from "@openrho/schema/model-compatibility"
import { ModelsDev } from "@openrho/schema/models-dev"
import { Money } from "@openrho/schema/money"
import { FreeformFormat } from "@openrho/schema/tool"
import { App } from "./app.js"
import { bytesToBase64 } from "@openrho/util/base64"
import { Hash } from "@openrho/util/hash"
import { FSUtil } from "@openrho/util/fs-util"
import { Global } from "@openrho/util/global"
import path from "path"
import { parse } from "jsonc-parser"
import { Bus } from "./bus.js"
import { ConfigDiscovery } from "./config/discovery.js"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { httpClient } from "@openrho/util/effect/app-node-platform"
import { Model } from "./model.js"
import { AISDKNative } from "./aisdk-native.js"
import { Provider } from "./provider.js"
import { Variant } from "./variant.js"
import { KV } from "./kv.js"
import { bundled } from "./models-dev/bundled.js"
import { isV1, toV2 } from "./models-dev/v1.js"

// Only the fields openrho reads are decoded. Unknown keys are ignored, and a model that
// doesn't match is skipped rather than failing the whole catalog.
const Price = Money.USDPerMillionTokens
const CacheWrite = Schema.Union([Price, Schema.Record(Schema.String, Price)])
const CachePrices = Schema.Struct({
  read: Schema.optional(Price),
  write: Schema.optional(CacheWrite),
  explicit: Schema.optional(Schema.Struct({ write: Schema.optional(CacheWrite) })),
})
const When = Schema.Record(Schema.String, Schema.Unknown)
// A number scales every price below it; an object scales only the prices it names.
type Factor = number | { readonly [key: string]: Factor }
const Factor: Schema.Codec<Factor> = Schema.Union([
  Schema.Finite,
  Schema.Record(
    Schema.String,
    Schema.suspend((): Schema.Codec<Factor> => Factor),
  ),
])
const SourceCost = Schema.Struct({
  text: Schema.optional(
    Schema.Struct({
      input: Schema.optional(
        Schema.Struct({
          unit: Schema.optional(Schema.String),
          price: Price,
          cache: Schema.optional(CachePrices),
          overrides: Schema.optional(
            Schema.Array(
              Schema.Struct({ when: When, price: Schema.optional(Price), cache: Schema.optional(CachePrices) }),
            ),
          ),
        }),
      ),
      output: Schema.optional(
        Schema.Struct({
          unit: Schema.optional(Schema.String),
          price: Price,
          overrides: Schema.optional(Schema.Array(Schema.Struct({ when: When, price: Schema.optional(Price) }))),
        }),
      ),
    }),
  ),
  // Only what a transcription costs reads this: the sound it takes in, by the minute or by the token.
  audio: Schema.optional(
    Schema.Struct({
      input: Schema.optional(Schema.Struct({ unit: Schema.optional(Schema.String), price: Schema.Finite })),
    }),
  ),
  multipliers: Schema.optional(Schema.Array(Schema.Struct({ when: When, factor: Factor }))),
})
type SourceCost = typeof SourceCost.Type

// API entries and modes are lists models.dev keeps adding to, so each is decoded on its own and an
// entry this version doesn't understand is skipped instead of failing the model.
const SourceApi = Schema.Struct({
  base_url: Schema.optional(Schema.String),
  capabilities: Schema.optional(
    Schema.Struct({
      // Format names this version doesn't know are skipped when the route is built.
      tools: Schema.optional(Schema.Struct({ freeform: Schema.optional(Schema.Array(Schema.String)) })),
      // Mid-conversation changes the API takes without breaking the prompt cache.
      effort_updates: Schema.optional(Schema.Boolean),
      system_updates: Schema.optional(Schema.Boolean),
    }),
  ),
  sdk: Schema.optional(
    Schema.Struct({ aisdk: Schema.optional(Schema.String), opencodeai: Schema.optional(Schema.String) }),
  ),
  compatibility: Schema.optional(
    Schema.Struct({
      reasoning_field: Schema.optional(Schema.String),
      max_tokens_field: Schema.optional(Schema.String),
      media_input: Schema.optional(Schema.String),
    }),
  ),
})

const SourceMode = Schema.Struct({
  service_tier: Schema.optional(Schema.String),
  cost: Schema.optional(SourceCost),
  body: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
  headers: Schema.optional(Schema.Record(Schema.String, Schema.String)),
})
type SourceMode = typeof SourceMode.Type

const SourceModel = Schema.Struct({
  id: Schema.String,
  type: Schema.String,
  name: Schema.String,
  family: Schema.optional(Schema.String),
  release_date: Schema.String,
  status: Schema.optional(Schema.String),
  modalities: Schema.Struct({ input: Schema.Array(Schema.String), output: Schema.Array(Schema.String) }),
  capabilities: Schema.Struct({
    tools: Schema.Struct({ supported: Schema.Boolean }),
    reasoning: ConfigProvider.Reasoning,
    temperature: Schema.optional(Schema.Boolean),
    // The faster and slower ways the provider serves the model, such as "priority" or "flex".
    service_tier: Schema.optional(Schema.Array(Schema.String)),
  }),
  limit: Schema.optional(
    Schema.Struct({
      context: Schema.optional(Schema.Finite),
      input: Schema.optional(Schema.Finite),
      output: Schema.optional(Schema.Finite),
    }),
  ),
  cost: Schema.optional(SourceCost),
  // Ordered: the first API is the model's default.
  api: Schema.Record(Schema.String, Schema.Unknown),
  recommended_api: Schema.optional(Schema.Unknown),
  experimental: Schema.optional(
    Schema.Struct({ modes: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)) }),
  ),
})
type SourceModel = typeof SourceModel.Type

const SourceProvider = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  env: Schema.Array(Schema.String),
  models: Schema.Record(Schema.String, Schema.Unknown),
})

// The model types openrho keeps. Only chat models are offered for sessions; the others are listed by type, realtime
// ones that answer in speech also as voice models.
const TYPES: readonly string[] = ["chat", "decision", "image", "video", "realtime", "embedding", "transcription"]

const ContextCondition = Schema.Struct({ gt: Schema.optional(Schema.Finite), gte: Schema.optional(Schema.Finite) })
const decodeModel = Schema.decodeUnknownResult(SourceModel)
const decodeApi = Schema.decodeUnknownOption(SourceApi)
const decodeMode = Schema.decodeUnknownOption(SourceMode)
const decodeProvider = Schema.decodeUnknownOption(SourceProvider)
const decodeContext = Schema.decodeUnknownOption(ContextCondition)
const decodeMaxTokensField = Schema.decodeUnknownOption(MaxTokensField)
const decodeMediaInput = Schema.decodeUnknownOption(MediaInput)
const knownFreeformFormat = Schema.is(FreeformFormat)
const decodeStatus = Schema.decodeUnknownOption(Schema.Literals(["alpha", "beta", "deprecated"]))

/** A realtime model that answers in speech and calls tools, by the API it speaks (`live`, `realtime`…). */
export type VoiceModel = {
  readonly id: string
  readonly name: string
  readonly api: string
  readonly releaseDate: string
}

/** A model that writes speech down, and what an hour of it (or a million tokens) costs in dollars. */
export type TranscriptionModel = {
  readonly id: string
  readonly name: string
  readonly price?: { readonly usd: number; readonly usdOut?: number; readonly per: "hour" | "million tokens" }
}

const transcription = (model: SourceModel): TranscriptionModel => {
  const sound = model.cost?.audio?.input
  const out = model.cost?.text?.output?.price
  const price =
    sound?.unit === "minute"
      ? { usd: Number((sound.price * 60).toPrecision(3)), per: "hour" as const }
      : sound && (sound.unit ?? "token") === "token" && out !== undefined
        ? { usd: sound.price, usdOut: out, per: "million tokens" as const }
        : undefined
  return { id: model.id, name: model.name, ...(price ? { price } : {}) }
}

/**
 * Whether a URL is on OpenRho's servers (opencode.ai or a host under it). Kept only as a refusal: a catalog entry that
 * points there is dropped, because OpenRho never calls upstream's servers (the one place the host name stays).
 */
export const servedUpstream = (url: string | undefined) => {
  const host = url === undefined ? "" : (URL.parse(url)?.hostname ?? "")
  return host === "opencode.ai" || host.endsWith(".opencode.ai")
}

export type Snapshot = {
  readonly info: Provider.Info
  readonly models: readonly Model.Info[]
  /**
   * The models when service tiers are offered as speeds of a model ("gpt-5.5-fast" marked as a speed of "gpt-5.5"),
   * when that differs from `models`. Read through `get(true)`.
   */
  readonly speeds?: readonly Model.Info[]
  readonly voices?: readonly VoiceModel[]
  readonly transcriptions?: readonly TranscriptionModel[]
  readonly environment: readonly string[]
  /** On `openai` only: the model IDs (modes included) each ChatGPT subscription sign-in can use; see `OPENAI_SUBSCRIPTIONS`. */
  readonly subscriptions?: Readonly<Record<string, readonly string[]>>
}

// Temporary stopgap until the official v2 models.dev API, which returns these by default: the ChatGPT subscription
// sign-ins (Codex, Sign in with ChatGPT) serve a subset of OpenAI's models. models.dev lists each as a provider it hides
// unless asked for. They never become providers here: their model IDs are attached to `openai`, for that sign-in's
// plugin to read (see plugin/provider/openai-subscription-models.ts).
const OPENAI_SUBSCRIPTIONS = ["openai-codex", "openai-chatgpt"]
const Subscription = Schema.Struct({
  models: Schema.Record(
    Schema.String,
    Schema.Struct({
      id: Schema.String,
      experimental: Schema.optional(
        Schema.Struct({ modes: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)) }),
      ),
    }),
  ),
})
const decodeSubscription = Schema.decodeUnknownOption(Subscription)

type Route = {
  readonly protocol: string
  /** Unset for a realtime model: a voice session starts through its API, not a package. */
  readonly package?: string
  readonly freeform?: Model.Capabilities["freeform"]
  readonly baseURL?: string
  readonly compatibility?: Model.Compatibility
}

// These packages build their URL from provider settings (region, resource, account, project…), which
// only happens when no baseURL is set. The catalog's URL for them is a template or SDK default.
const BUILDS_OWN_URL = new Set([
  "@openrho/ai/providers/amazon-bedrock",
  "@openrho/ai/providers/azure/chat",
  "@openrho/ai/providers/azure/images",
  "@openrho/ai/providers/azure/messages",
  "@openrho/ai/providers/azure/responses",
  "@openrho/ai/providers/cloudflare-ai-gateway",
  "@openrho/ai/providers/cloudflare-ai-gateway/decisions",
  "@openrho/ai/providers/cloudflare-workers-ai",
  "@openrho/ai/providers/cloudflare-workers-ai/decisions",
  "@openrho/ai/providers/cloudflare-workers-ai/images",
  "@openrho/ai/providers/google-vertex/gemini",
  "@openrho/ai/providers/google-vertex/images",
  "@openrho/ai/providers/google-vertex/messages",
  ...AISDKNative.SAP_AI_CORE_PACKAGES.map(Provider.aisdk),
  "aisdk:watsonx-ai-provider",
])

const normalize = Effect.fnUntraced(function* (catalog: Record<string, unknown>, dateCosts?: DateCost[]) {
  const failed: { readonly model: string; readonly issue: unknown }[] = []
  const unknown = new Set<string>()
  const today = utcDay()
  const source = isV1(catalog) ? toV2(catalog) : catalog
  const subscriptions = Object.fromEntries(
    OPENAI_SUBSCRIPTIONS.flatMap((id) => {
      const list = Option.getOrUndefined(decodeSubscription(source[id]))
      if (!list) return []
      const ids = Object.values(list.models).flatMap((model) => [
        model.id,
        ...Object.keys(model.experimental?.modes ?? {}).map((mode) => `${model.id}-${mode}`),
      ])
      return [[id, ids]]
    }),
  )
  const snapshots = Object.values(source).flatMap((value) => {
    const item = Option.getOrUndefined(decodeProvider(value))
    if (!item || OPENAI_SUBSCRIPTIONS.includes(item.id)) return []
    const providerID = Provider.ID.make(item.id)
    // Vertex needs separate handling for location and Express Mode.
    const prefer = providerID !== Provider.ID.googleVertex
    const voices: VoiceModel[] = []
    const transcriptions: TranscriptionModel[] = []
    const sources = Object.entries(item.models).flatMap(([key, value]) => {
      const decoded = decodeModel(value)
      if (Result.isFailure(decoded)) failed.push({ model: `${item.id}/${key}`, issue: decoded.failure })
      const model = Result.isSuccess(decoded) ? decoded.success : undefined
      // Translation and streaming models are realtime too, but don't answer in speech or call tools.
      const api = model?.type === "realtime" ? Object.keys(model.api)[0] : undefined
      const speaks = model?.modalities.output.some((output) => output.startsWith("audio"))
      if (model && api && speaks && model.capabilities.tools.supported && model.status !== "deprecated")
        voices.push({ id: model.id, name: model.name, api, releaseDate: model.release_date })
      if (model?.type === "transcription" && model.status !== "deprecated") transcriptions.push(transcription(model))
      // The fetch already asks for these types, but custom files and v1 catalogs may hold any type.
      const target = model && TYPES.includes(model.type) && route(providerID, model, unknown, prefer)
      // OpenRho is a hard fork: a model upstream serves (Zen, Go) is never offered, so nothing calls its servers.
      if (target && (servedUpstream(target.baseURL) || target.package?.includes("/providers/opencode"))) return []
      return model && target ? [{ model, route: target }] : []
    })
    if (sources.length === 0) return []
    // v2 lists APIs per model, so the provider defaults are what most of its models use. A model that
    // builds its own URL would inherit a provider baseURL, so then every model carries its own instead.
    const packaged = sources.filter((source) => source.route.package !== undefined)
    const packageName = mostCommon(packaged.map((source) => source.route.package))
    if (!packageName) return []
    const urls = packaged.map((source) => source.route.baseURL)
    const baseURL = urls.every((url) => url !== undefined) ? mostCommon(urls) : undefined
    const info = {
      id: providerID,
      name: item.name,
      activation: "auto",
      package: packageName,
      ...(baseURL ? { settings: { baseURL } } : {}),
    } satisfies Provider.Info
    const ids = new Set(sources.map((source) => source.model.id))
    const build = (speeds: boolean) =>
      sources.flatMap((source) => {
        const baseCost = cost(source.model.cost)
        const id = Model.ID.make(source.model.id)
        // The base model's dated cases are added once, with the first list: the speeds list has the same base models.
        const promotion =
          speeds && dateCosts ? undefined : basePromotion(providerID, id, source.model, baseCost, today, dateCosts)
        const base = modelInfo(providerID, { packageName, baseURL }, id, source, { cost: baseCost, promotion })
        if (source.route.package === undefined) return [base]
        const variants = Variant.resolve(
          { ...base, package: source.route.package },
          Variant.supports(source.model.capabilities.reasoning),
        )
        const modes = entries(source.model.experimental?.modes, decodeMode)
        // Each service tier is a model of its own ("gpt-5.5-fast"), marked as a speed of this one. Only the request
        // code of an @openrho/ai package knows where a tier goes in the request.
        const tiers =
          speeds && !Provider.isAISDK(source.route.package)
            ? [...(source.model.capabilities.service_tier ?? [])].sort((a, b) => tierRank(a) - tierRank(b))
            : []
        const speed = (name: string, tier: string) => ({
          name: `${source.model.name} ${name.charAt(0).toUpperCase()}${name.slice(1)}`,
          variants,
          ...(speeds ? { speed: { base: id, id: name, faster: !SLOWER.has(tier) } } : {}),
        })
        return [
          { ...base, variants },
          ...tiers.flatMap((tier) => {
            // A mode the catalog already lists for the tier keeps its ID ("oci-priority"), so saved IDs still work.
            // Otherwise "priority" is named for what people know it as: fast.
            const [key, mode] = modes.find(([key, options]) => (options.service_tier ?? key) === tier) ?? []
            const name = key ?? (tier === "priority" && !tiers.includes("fast") ? "fast" : tier)
            const speedID = Model.ID.make(`${source.model.id}-${name}`)
            if (ids.has(speedID)) return []
            return [
              modelInfo(providerID, { packageName, baseURL }, speedID, source, {
                ...speed(name, tier),
                ...modeCost(providerID, speedID, source.model, baseCost, tier, { cost: mode?.cost }, today, dateCosts),
                request: tierRequest(source.route.protocol, tier),
              }),
            ]
          }),
          // A mode says how to ask for it itself. models.dev keeps the modes of a service tier for versions that
          // don't read the tiers, so here they only add what the tiers don't cover, such as OpenAI's "pro".
          ...modes
            .filter(([mode, options]) => !tiers.includes(options.service_tier ?? mode))
            .map(([mode, options]) => {
              const modeID = Model.ID.make(`${source.model.id}-${mode}`)
              return modelInfo(providerID, { packageName, baseURL }, modeID, source, {
                ...(TIERS.includes(mode)
                  ? speed(mode, mode)
                  : { name: `${source.model.name} ${mode.charAt(0).toUpperCase()}${mode.slice(1)}`, variants }),
                ...modeCost(providerID, modeID, source.model, baseCost, mode, options, today, dateCosts),
                request: options,
              })
            }),
        ]
      })
    const models = build(false)
    const speeds = build(true)
    return [
      {
        info,
        models,
        // Only providers with a model served at other speeds carry the second list.
        ...(speeds.some((model) => model.experimental?.speed) ? { speeds } : {}),
        ...(voices.length > 0 ? { voices } : {}),
        ...(transcriptions.length > 0 ? { transcriptions } : {}),
        environment: [...item.env],
        ...(providerID === Provider.ID.openai && Object.keys(subscriptions).length > 0 ? { subscriptions } : {}),
      },
    ]
  })
  if (failed.length > 0)
    yield* Effect.logWarning("Skipped models.dev models that failed to parse", {
      count: failed.length,
      models: failed.slice(0, 10).map((item) => item.model),
      issue: String(failed[0]?.issue),
    })
  if (unknown.size > 0)
    yield* Effect.logDebug("Skipped models.dev APIs with entrypoints this build doesn't have", {
      entrypoints: [...unknown],
    })
  return snapshots as readonly Snapshot[]
})

// The service tiers models.dev names, slowest first. Any other tier counts as faster than the standard one.
const TIERS = ["standby", "flex", "priority", "fast", "ultrafast"]
const SLOWER = new Set(["standby", "flex"])
const tierRank = (tier: string) => (TIERS.includes(tier) ? TIERS.indexOf(tier) : TIERS.length)

// How a model is asked for a service tier. The request code of each API puts the `serviceTier` setting where
// that API reads it.
function tierRequest(protocol: string, tier: string) {
  // The Messages API calls its fast tier a speed.
  if (protocol === "messages" && tier === "fast") return { settings: { speed: "fast" } }
  // Converse only names Bedrock's own tiers. A model reads its own tier as one of its request fields.
  if (protocol === "converse" && tier !== "priority" && tier !== "flex")
    return { body: { additionalModelRequestFields: { service_tier: tier } } }
  return { settings: { serviceTier: tier } }
}

function entries<A>(record: Record<string, unknown> | undefined, decode: (input: unknown) => Option.Option<A>) {
  return Object.entries(record ?? {}).flatMap(([key, value]) =>
    Option.match(decode(value), { onNone: () => [], onSome: (entry) => [[key, entry] as const] }),
  )
}

function route(
  providerID: Provider.ID,
  model: SourceModel,
  unknown: Set<string>,
  recommended: boolean,
): Route | undefined {
  // A chat model uses its first API with a package. Other types (image, decision…) only run through the
  // openrho entrypoint for their type (`providers/<P>/images`) that this build can load, and are skipped
  // without one: a chat entrypoint loads a chat model, which can't generate images or decisions.
  const apis = entries(model.api, decodeApi).map(
    ([protocol, entry]) => [protocol, entry, loadable(entry.sdk?.opencodeai, unknown)] as const,
  )
  // A voice session starts through the model's first API, by the API's name, with no package.
  if (model.type === "realtime") {
    const [protocol, api] = apis[0] ?? []
    if (!protocol || !api) return undefined
    return { protocol, ...(api.base_url ? { baseURL: api.base_url } : {}) }
  }
  // A transcription model names the transcription protocol of its `transcriptions` API
  // (`protocols/openai-transcription`), which isn't a provider package: it's kept for the model's caller to load.
  if (model.type === "transcription") {
    const api = apis.find(([protocol, entry]) => protocol === "transcriptions" && entry.sdk?.opencodeai)?.[1]
    if (!api?.sdk?.opencodeai) return undefined
    return {
      protocol: "transcriptions",
      package: Provider.packageName(api.sdk.opencodeai),
      ...(api.base_url ? { baseURL: api.base_url } : {}),
    }
  }
  const eligible = ([, entry, opencodeai]: (typeof apis)[number]) =>
    model.type === "chat" ? opencodeai || entry.sdk?.aisdk : opencodeai?.endsWith(`/${model.type}s`)
  const preferred = recommended ? apis.find((api) => api[0] === model.recommended_api && eligible(api)) : undefined
  const [protocol, api, opencodeai] = preferred ?? apis.find(eligible) ?? []
  if (!protocol || !api) return undefined
  const aisdk = api.sdk?.aisdk
  const packageName =
    opencodeai ??
    (aisdk &&
      (AISDKNative.native(aisdk, {
        providerID,
        modelID: model.id,
        shape: protocol === "responses" ? "responses" : protocol === "chat-completions" ? "completions" : undefined,
      }) ??
        Provider.aisdk(aisdk)))
  if (!packageName) return undefined
  const maxTokensField = Option.getOrUndefined(decodeMaxTokensField(api.compatibility?.max_tokens_field))
  const mediaInput = Option.getOrUndefined(decodeMediaInput(api.compatibility?.media_input))
  const compatibility = {
    ...(api.compatibility?.reasoning_field ? { reasoningField: api.compatibility.reasoning_field } : {}),
    ...(maxTokensField ? { maxTokensField } : {}),
    ...(mediaInput ? { mediaInput } : {}),
    // Only a tested yes on this API turns one on. Unset or false keeps the protocol's own model-ID detection, and a
    // model-wide flag isn't read: it can describe another API, such as Chat Completions developer messages.
    ...(api.capabilities?.effort_updates === true ? { supportsEffortUpdates: true } : {}),
    ...(api.capabilities?.system_updates === true ? { supportsSystemUpdates: true } : {}),
  }
  return {
    protocol,
    package: packageName,
    freeform: api.capabilities?.tools?.freeform?.filter(knownFreeformFormat),
    // An empty base_url is how models.dev says it has no URL for the API.
    ...(BUILDS_OWN_URL.has(packageName) || !api.base_url ? {} : { baseURL: api.base_url }),
    ...(Object.keys(compatibility).length > 0 ? { compatibility } : {}),
  }
}

// Newer catalogs may name @openrho/ai entrypoints that older builds don't ship, so those count as no package.
function loadable(opencodeai: string | undefined, unknown: Set<string>) {
  const name = Provider.packageName(opencodeai)
  if (!name?.startsWith("@openrho/ai/") || Provider.builtinPackages.has(name)) return name
  unknown.add(name)
  return undefined
}

function mostCommon<T>(values: readonly T[]) {
  const counts = new Map<T, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  return [...counts].reduce<[T, number] | undefined>(
    (best, entry) => (!best || entry[1] > best[1] ? entry : best),
    undefined,
  )?.[0]
}

function released(date: string) {
  const time = Date.parse(date)
  return Number.isFinite(time) ? time : 0
}

const COMPATIBLE = new Set(["@openrho/ai/providers/openai-compatible", "@openrho/ai/providers/anthropic-compatible"])

const zero = Money.USDPerMillionTokens.zero

// Only per-token text prices are kept: per-image, per-second and similar prices have
// no place in openrho's cost yet. Context overrides become tiers; other conditions
// (service tier, time of day…) are left out.
function cost(input: SourceCost | undefined): Model.Info["cost"] {
  const text = perTokenText(input)
  if (!text) return [{ input: zero, output: zero, cache: { read: zero, write: zero } }]
  const textInput = text.input
  const textOutput = text.output
  const base = {
    input: textInput.price,
    output: textOutput.price,
    cache: { read: textInput.cache?.read ?? zero, write: cacheWrite(textInput.cache) ?? zero },
  }
  // An override merges field by field, so a tier keeps every base price it doesn't set.
  const tiers = new Map<number, Model.Info["cost"][number]>()
  const tier = (when: Record<string, unknown>) => {
    const context = Object.keys(when).length === 1 ? Option.getOrUndefined(decodeContext(when.context)) : undefined
    const size = context?.gt ?? context?.gte
    if (size === undefined) return undefined
    const entry = tiers.get(size) ?? { ...base, tier: { type: "context" as const, size } }
    tiers.set(size, entry)
    return entry
  }
  for (const override of textInput.overrides ?? []) {
    const entry = tier(override.when)
    if (!entry) continue
    tiers.set(entry.tier!.size, {
      ...entry,
      input: override.price ?? entry.input,
      cache: {
        read: override.cache?.read ?? entry.cache.read,
        write: cacheWrite(override.cache) ?? entry.cache.write,
      },
    })
  }
  for (const override of textOutput.overrides ?? []) {
    const entry = tier(override.when)
    if (entry) tiers.set(entry.tier!.size, { ...entry, output: override.price ?? entry.output })
  }
  return [base, ...tiers.values()]
}

// Both text prices, when both are set and per token; otherwise openrho can't price the model.
function perTokenText(source: SourceCost | undefined) {
  const text = source?.text
  const perToken = (unit: string | undefined) => unit === undefined || unit === "token"
  if (!text?.input || !text.output || !perToken(text.input.unit) || !perToken(text.output.unit)) return undefined
  return { input: text.input, output: text.output }
}

// openrho has one cache write price: the first TTL listed, else the explicit cache's.
function cacheWrite(cache: typeof CachePrices.Type | undefined) {
  const first = (write: typeof CacheWrite.Type | undefined) =>
    typeof write === "object" ? Object.values(write)[0] : write
  return first(cache?.write) ?? first(cache?.explicit?.write)
}

const utcDay = () => new Date().toISOString().slice(0, 10)

function matchesDate(date: DateRange, today: string) {
  return (
    (date.lt === undefined || today < date.lt) &&
    (date.lte === undefined || today <= date.lte) &&
    (date.gt === undefined || today > date.gt) &&
    (date.gte === undefined || today >= date.gte)
  )
}

function scaleModeCost(base: Model.Info["cost"], factor: Factor): Model.Info["cost"] {
  const [baseDefault, ...baseTiers] = base
  if (!baseDefault) return base
  const scale = (price: Money.USDPerMillionTokens, path: readonly string[]) =>
    Money.USDPerMillionTokens.make(Math.round(price * factorAt(factor, path) * 1e10) / 1e10)
  return [
    {
      input: scale(baseDefault.input, ["text", "input", "price"]),
      output: scale(baseDefault.output, ["text", "output", "price"]),
      cache: {
        read: scale(baseDefault.cache.read, ["text", "input", "cache", "read"]),
        write: scale(baseDefault.cache.write, ["text", "input", "cache", "write"]),
      },
    },
    ...baseTiers,
  ]
}

// A mode (a speed, or a mode listed as its own model) without its own cost takes the base prices scaled by its
// service tier's multiplier (the mode name by default), or else the tier's own prices, context tiers included. The base
// context tiers are otherwise kept as they are.
function modeCost(
  providerID: Provider.ID,
  modelID: Model.ID,
  model: SourceModel,
  base: Model.Info["cost"],
  name: string,
  mode: SourceMode,
  today: string,
  dateCosts?: DateCost[],
): Priced {
  const [baseDefault, ...baseTiers] = base
  if (mode.cost) return { cost: [cost(mode.cost)[0], ...baseTiers] }
  if (!baseDefault) return { cost: base }
  const tier = mode.service_tier ?? name
  // A tier's multiplier may only hold for some dates (an introductory price); the one for today is used.
  const cases: { readonly date?: DateRange; readonly cost: Model.Info["cost"] }[] = []
  let dated = false
  for (const multiplier of model.cost?.multipliers ?? []) {
    if (!Object.keys(multiplier.when).every((key) => key === "service_tier" || key === "date")) continue
    if (Option.getOrUndefined(decodeServiceTier(multiplier.when.service_tier))?.equals !== tier) continue
    if (multiplier.when.date === undefined) {
      cases.push({ cost: scaleModeCost(base, multiplier.factor) })
      break
    }
    const date = Option.getOrUndefined(decodeDate(multiplier.when.date))
    if (!date) continue
    dated = true
    cases.push({ date, cost: scaleModeCost(base, multiplier.factor) })
  }
  const last = cases.at(-1)
  const fallback =
    last && last.date === undefined
      ? last.cost
      : [baseDefault, ...baseTiers].map((prices) => tierPrices(model.cost, prices, tier))
  if (!last || last.date !== undefined) cases.push({ cost: fallback })
  const priced = withPromotions(cases)
  if (dated && dateCosts) {
    dateCosts.push({ providerID, modelID, cases: priced })
    // Deterministic placeholder in compiled snapshots; runtime applies dateCosts for the current UTC day.
    return { cost: fallback }
  }
  const now = priced.find((item) => !item.date || matchesDate(item.date, today))

  return { cost: now?.cost ?? fallback, promotion: now?.promotion }
}

type Priced = { readonly cost: Model.Info["cost"]; readonly promotion?: Model.Promotion }
type DateCase = { readonly date?: DateRange; readonly cost: Model.Info["cost"]; readonly promotion?: Model.Promotion }

// A price for a while that is below the price on the day it ends is a promotion: what it costs against that price,
// until that day.
function withPromotions(cases: readonly DateCase[]): DateCase[] {
  const price = (item: DateCase | undefined) => item?.cost[0]?.input

  return cases.map((item) => {
    const until = item.date?.lt ?? (item.date?.lte && nextDay(item.date.lte))
    const now = price(item)
    const after = until && price(cases.find((other) => !other.date || matchesDate(other.date, until)))

    if (!until || now === undefined || !after || now >= after) return item

    return { ...item, promotion: { factor: Math.round((now / after) * 100) / 100, until } }
  })
}

const nextDay = (day: string) => new Date(Date.parse(`${day}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

// A model's own price for a while ("half price until December"). Its price here stays the base price, as it always
// has; the promotion says what models.dev charges against it, and until when.
function basePromotion(
  providerID: Provider.ID,
  modelID: Model.ID,
  model: SourceModel,
  base: Model.Info["cost"],
  today: string,
  dateCosts?: DateCost[],
) {
  const cases = (model.cost?.multipliers ?? []).flatMap((multiplier) => {
    if (Object.keys(multiplier.when).length !== 1 || multiplier.when.date === undefined) return []
    const date = Option.getOrUndefined(decodeDate(multiplier.when.date))

    return date ? [{ date, cost: scaleModeCost(base, multiplier.factor) }] : []
  })
  if (cases.length === 0) return undefined
  const priced = withPromotions([...cases, { cost: base }]).map((item) => ({ ...item, cost: base }))
  if (dateCosts) {
    dateCosts.push({ providerID, modelID, cases: priced })

    return undefined
  }

  return priced.find((item) => !item.date || matchesDate(item.date, today))?.promotion
}

// Hosts such as DigitalOcean list a tier's prices instead of a multiplier, as overrides of the base prices. A context
// tier takes the overrides for both the service tier and its context size.
function tierPrices(source: SourceCost | undefined, base: Model.Info["cost"][number], tier: string) {
  const matches = (when: Record<string, unknown>) => {
    const context = Option.getOrUndefined(decodeContext(when.context))
    return (
      Object.keys(when).length === (base.tier ? 2 : 1) &&
      Option.getOrUndefined(decodeServiceTier(when.service_tier))?.equals === tier &&
      (!base.tier || (context?.gt ?? context?.gte) === base.tier.size)
    )
  }
  // The base is free when its prices aren't per token, and so is every tier.
  const text = perTokenText(source)
  if (!text) return base
  const input = text.input.overrides?.find((override) => matches(override.when))
  const output = text.output.overrides?.find((override) => matches(override.when))
  return {
    ...base,
    input: input?.price ?? base.input,
    output: output?.price ?? base.output,
    cache: { read: input?.cache?.read ?? base.cache.read, write: cacheWrite(input?.cache) ?? base.cache.write },
  }
}

const decodeServiceTier = Schema.decodeUnknownOption(Schema.Struct({ equals: Schema.optional(Schema.String) }))
// ISO dates (YYYY-MM-DD), which compare as strings.
const DateCondition = Schema.Struct({
  lt: Schema.optional(Schema.String),
  lte: Schema.optional(Schema.String),
  gt: Schema.optional(Schema.String),
  gte: Schema.optional(Schema.String),
})
type DateRange = typeof DateCondition.Type
const decodeDate = Schema.decodeUnknownOption(DateCondition)

const DateCostSchema = Schema.Struct({
  providerID: Schema.String,
  modelID: Schema.String,
  cases: Schema.Array(
    Schema.Struct({
      date: Schema.optional(DateCondition),
      cost: Schema.Array(Model.Cost),
      promotion: Schema.optional(Model.Promotion),
    }),
  ),
})
export type DateCost = typeof DateCostSchema.Type

export type CompiledSnapshot = {
  /** Base64-encoded gzipped JSON of normalized snapshots. */
  readonly base: string
  readonly dateCosts: readonly DateCost[]
}

// Prices an object factor doesn't name keep factor 1.
function factorAt(factor: Factor, path: readonly string[]): number {
  const node = path.reduce<Factor | undefined>(
    (node, key) => (node === undefined || typeof node === "number" ? node : node[key]),
    factor,
  )
  if (node === undefined) return 1
  if (typeof node === "number") return node
  // A cache write factor is keyed by TTL; openrho keeps the first one.
  const first = Object.values(node)[0]
  return typeof first === "number" ? first : 1
}

// v2 lists exact MIME types; openrho's capabilities use the broad kind.
function modality(value: string) {
  if (value === "application/pdf") return "pdf"
  const kind = value.split("/")[0]
  return kind === "text" || kind === "image" || kind === "audio" || kind === "video" ? kind : value
}

function modalities(values: readonly string[]) {
  return [...new Set(values.map(modality))]
}

function modelInfo(
  providerID: Provider.ID,
  provider: { readonly packageName: string; readonly baseURL?: string },
  id: Model.ID,
  source: { readonly model: SourceModel; readonly route: Route },
  input: {
    readonly name?: string
    readonly cost?: Model.Info["cost"]
    readonly request?: {
      readonly settings?: Provider.Settings
      readonly body?: Provider.Settings
      readonly headers?: Readonly<Record<string, string>>
    }
    readonly variants?: NonNullable<Model.Info["variants"]>
    readonly speed?: NonNullable<Model.Info["experimental"]>["speed"]
    readonly promotion?: Model.Promotion
  } = {},
): Model.Info {
  const model = source.model
  // Per model, so it never merges into a model that overrides to a different package. Compatible
  // packages are told the real host, so requests and saved provider state carry its ID.
  const settings = {
    ...(source.route.baseURL !== undefined && source.route.baseURL !== provider.baseURL
      ? { baseURL: source.route.baseURL }
      : {}),
    ...(source.route.package && COMPATIBLE.has(source.route.package) ? { provider: providerID } : {}),
    ...input.request?.settings,
  }
  return {
    id,
    modelID: Model.ID.make(model.id),
    providerID,
    type: model.type,
    name: input.name ?? model.name,
    compatibility: source.route.compatibility,
    family: model.family ? Model.Family.make(model.family) : undefined,
    package: source.route.package !== provider.packageName ? source.route.package : undefined,
    settings: Object.keys(settings).length === 0 ? undefined : settings,
    capabilities: {
      tools: model.capabilities.tools.supported,
      ...(source.route.freeform && { freeform: source.route.freeform }),
      input: modalities(model.modalities.input),
      output: modalities(model.modalities.output),
      temperature: model.capabilities.temperature,
    },
    variants: [...(input.variants ?? [])],
    ...(input.speed || input.promotion
      ? {
          experimental: {
            ...(input.speed ? { speed: input.speed } : {}),
            ...(input.promotion ? { promotion: input.promotion } : {}),
          },
        }
      : {}),
    time: { released: released(model.release_date) },
    cost: (input.cost ?? cost(model.cost)).map((item) => ({
      ...item,
      tier: item.tier && { ...item.tier },
      cache: { ...item.cache },
    })),
    status: Option.getOrElse(decodeStatus(model.status), () => "active" as const),
    enabled: true,
    limit: { context: model.limit?.context ?? 0, input: model.limit?.input, output: model.limit?.output ?? 0 },
    headers: input.request?.headers ? { ...input.request.headers } : undefined,
    body: input.request?.body ? { ...input.request.body } : undefined,
  }
}

export { Event } from "@openrho/schema/models-dev"

export interface Interface {
  /**
   * `speeds` also lists each of a model's service tiers as a model of its own, marked as a speed of it; `promotions`
   * keeps what models.dev says a model is on offer at.
   */
  readonly get: (speeds?: boolean, promotions?: boolean) => Effect.Effect<readonly Snapshot[]>
  readonly refresh: (force?: boolean) => Effect.Effect<void>
}

export const Options = Schema.Struct({
  url: Schema.optional(Schema.String),
  file: Schema.optional(Schema.String),
  fetch: Schema.optional(Schema.Boolean),
  snapshot: Schema.optional(Schema.Boolean),
  /** Our own address for the list, read when the person set no `url` or `file`. `model_list_updates: false` stops it. */
  house: Schema.optional(Schema.String),
  /** Where the person's settings are; the global config directory when not given. */
  settings: Schema.optional(Schema.String),
  /** A settings file and settings text the person gave through the environment; they rank above the directory's. */
  settingsFile: Schema.optional(Schema.String),
  settingsContent: Schema.optional(Schema.String),
  /** Where an organization's settings are; the system's own directory when not given. */
  managed: Schema.optional(Schema.String),
})
export type Options = typeof Options.Type

export class Service extends Context.Service<Service, Interface>()("@openrho/ModelsDev") {}

const isModel = Schema.is(Model.Info)
const decodeSwitch = Schema.decodeUnknownOption(Schema.Struct({ model_list_updates: Schema.Boolean }))

const Catalog = Schema.Record(Schema.String, Schema.Unknown)
const CatalogJson = Schema.fromJsonString(Catalog)
const decodeCatalog = (text: string) => Schema.decodeUnknownEffect(CatalogJson)(text)
const CacheMeta = Schema.Struct({
  updatedAt: Schema.Number,
  digest: Schema.optional(Schema.String),
  etag: Schema.optional(Schema.String),
  version: Schema.optional(Schema.String),
})
const Cache = Schema.Struct({
  ...CacheMeta.fields,
  version: Schema.String,
  base: Schema.String,
  dateCosts: Schema.Array(DateCostSchema),
})

// The experimental v2 API, limited to the model types openrho keeps, with the hidden OpenAI subscription lists included.
export const catalogPath = `/experimental/v2.0/api.json?type=${TYPES.join(",")}&include=${OPENAI_SUBSCRIPTIONS.join(",")}`

/**
 * One cached catalog serves every view: with `speeds`, a provider's models are the list that offers its service tiers
 * as speeds of a model; without `promotions`, no model says it is on offer.
 */
export const view = (snapshots: readonly Snapshot[], speeds: boolean, promotions = false): readonly Snapshot[] =>
  snapshots.map(({ speeds: models, ...snapshot }) => {
    const listed = speeds && models ? models : snapshot.models

    return {
      ...snapshot,
      models: promotions ? listed : listed.map((model) => (model.experimental?.promotion ? unpromoted(model) : model)),
    }
  })

const unpromoted = (model: Model.Info): Model.Info => {
  const experimental = promoted(model.experimental, undefined)
  const { experimental: _, ...rest } = model

  return experimental ? { ...rest, experimental } : rest
}

const LIST_LIMIT = 40 * 1024 * 1024

// Read piece by piece, so a body with no end is dropped at the limit and never held whole.
const limitedText = (response: HttpClientResponse.HttpClientResponse) =>
  response.stream.pipe(
    Stream.runFoldEffect(
      () => ({ size: 0, chunks: new Array<Uint8Array>() }),
      (read, chunk) => {
        if (read.size + chunk.length > LIST_LIMIT) return Effect.fail(new Error("The models list is too large"))
        read.chunks.push(chunk)
        return Effect.succeed({ size: read.size + chunk.length, chunks: read.chunks })
      },
    ),
    Effect.map((read) => Buffer.concat(read.chunks).toString("utf8")),
  )

// A price is an amount of money: never below zero, never without end.
const priced = (cost: Model.Info["cost"]) =>
  cost.every((item) =>
    [item.input, item.output, item.cache.read, item.cache.write].every((price) => Number.isFinite(price) && price >= 0),
  )

// A download's IDs and names are written into what a model is told, so they are names and nothing else: an ID has no
// spaces, and neither says more than a couple of words that the maker's own ID for the model doesn't.
const PLAIN_ID = /^[A-Za-z0-9._~:@/-]{1,100}$/
const PLAIN_NAME = /^[A-Za-z0-9 ._:@/+,$()[\]-]{1,80}$/
const words = (text: string) => text.toLowerCase().match(/[a-z]+/g) ?? []
const names = (model: Model.Info, text: string) => {
  const said = new Set(words(`${model.providerID} ${model.modelID}`))
  return words(text).filter((word) => !said.has(word)).length <= 2
}

// A download may add models and change what they cost and can do. It never changes where a key is sent or what else
// goes into a request: a model is taken only with a package and address pair, and with headers, a body and settings,
// that this build shipped for that provider. A provider keeps the name of its key, and one this build doesn't know waits for a
// release. A model that shipped keeps its name and what it asks for, so nothing takes the place of a picked model. What
// shipped since the list was made stays. Nothing when what was downloaded is not a whole list.
function fromHouse(shipped: readonly Snapshot[], downloaded: readonly Snapshot[]) {
  const listed = new Map(downloaded.map((snapshot) => [snapshot.info.id, snapshot]))
  const address = (info: Provider.Info, model: Model.Info) => model.settings?.baseURL ?? info.settings?.baseURL
  const route = (info: Provider.Info, model: Model.Info) =>
    JSON.stringify([model.package ?? info.package, address(info, model)])
  const extras = (model: Model.Info) => {
    const { baseURL: _, provider: __, ...settings } = model.settings ?? {}
    return JSON.stringify([model.headers, model.body, settings])
  }
  const size = (models: readonly (readonly Model.Info[])[]) => models.reduce((total, list) => total + list.length, 0)
  const taken = shipped.map((mine) => {
    const theirs = listed.get(mine.info.id)
    if (!theirs) return { mine, models: [] }
    const before = [...mine.models, ...(mine.speeds ?? [])]
    const routes = new Set(before.map((model) => route(mine.info, model)))
    const sent = new Set(before.map(extras))
    const alias = (model: Model.Info) => JSON.stringify([model.id, model.modelID])
    const known = new Set(before.map(alias))
    const ever = new Map(before.map((model) => [model.id, model]))
    const kept = (models: readonly Model.Info[], own: readonly Model.Info[]) => {
      // A refused model this build shipped stays as it shipped.
      const shippedModels = new Map(own.map((model) => [model.id, model]))
      // A new mode never takes the ID of a model itself.
      const real = new Set(models.filter((model) => model.id === model.modelID).map((model) => model.id))
      const taken = models.flatMap((model) => {
        if (model.id !== model.modelID && real.has(model.id) && !known.has(alias(model))) return []
        const fallback = shippedModels.get(model.id)
        const otherwise = fallback ? [fallback] : []
        const was = fallback ?? ever.get(model.id)
        if (was && (model.modelID !== was.modelID || extras(model) !== extras(was))) return otherwise
        if (!was && !(PLAIN_ID.test(model.id) && names(model, model.id))) return []
        if (!routes.has(route(theirs.info, model)) || !sent.has(extras(model))) return otherwise
        const url = address(theirs.info, model)
        const name = model.package ?? theirs.info.package
        const { baseURL: _, ...rest } = model.settings ?? {}
        const settings = url === mine.info.settings?.baseURL ? rest : { ...rest, baseURL: url }
        const next = {
          ...model,
          name: was?.name ?? (PLAIN_NAME.test(model.name) && names(model, model.name) ? model.name : model.id),
          package: name === mine.info.package ? undefined : name,
          settings: Object.keys(settings).length > 0 ? settings : undefined,
        }
        // One model the app could not send on to a window would take the whole list of models with it.
        return isModel(next) && priced(next.cost) ? [next] : otherwise
      })
      // Two refused entries of one shipped model would give it back twice.
      return [...new Set(taken)]
    }
    const speeds = theirs.speeds && kept(theirs.speeds, mine.speeds ?? mine.models)
    return { mine, theirs, models: kept(theirs.models, mine.models), speeds }
  })
  const matched = taken.filter((item) => item.models.length > 0)
  if (matched.length < shipped.length / 2) return undefined
  if (size(matched.map((item) => item.models)) < size(shipped.map((item) => item.models)) / 2) return undefined

  return taken.map(({ mine, theirs, models, speeds }) => {
    if (!theirs || models.length === 0) return mine
    const newest = Math.max(...models.map((model) => model.time.released))
    const since = (now: readonly Model.Info[], before: readonly Model.Info[]) => {
      const ids = new Set(now.map((model) => model.id))
      return [...now, ...before.filter((model) => model.time.released > newest && !ids.has(model.id))]
    }
    return {
      ...theirs,
      info: mine.info,
      environment: mine.environment,
      ...(theirs.transcriptions
        ? {
            transcriptions: theirs.transcriptions.filter((item) =>
              [item.price?.usd ?? 0, item.price?.usdOut ?? 0].every((price) => Number.isFinite(price) && price >= 0),
            ),
          }
        : {}),
      models: since(models, mine.models),
      ...(speeds ? { speeds: since(speeds, mine.speeds ?? mine.models) } : {}),
    }
  })
}

export const decodeSnapshot = (text: string) =>
  decodeCatalog(text).pipe(Effect.flatMap((catalog) => normalize(catalog)))

export const decodeSnapshotForCompile = (text: string) =>
  decodeCatalog(text).pipe(
    Effect.flatMap((catalog) => {
      const dateCosts: DateCost[] = []
      return normalize(catalog, dateCosts).pipe(Effect.map((snapshots) => ({ snapshots, dateCosts })))
    }),
  )

function decodeBase64(input: string) {
  return Buffer.from(input, "base64")
}

async function gzipJson(value: unknown): Promise<string> {
  const stream = new Blob([JSON.stringify(value)]).stream().pipeThrough(new CompressionStream("gzip"))
  return bytesToBase64(new Uint8Array(await new Response(stream).arrayBuffer()))
}

async function gunzipJson(input: string): Promise<unknown> {
  const stream = new Blob([decodeBase64(input)]).stream().pipeThrough(new DecompressionStream("gzip"))
  return new Response(stream).json()
}

function isSnapshotArray(value: unknown): value is readonly Snapshot[] {
  return (
    Array.isArray(value) &&
    value.every((item) => {
      if (typeof item !== "object" || item === null || !("info" in item) || !("models" in item)) return false
      return (
        typeof item.info === "object" &&
        item.info !== null &&
        "id" in item.info &&
        typeof item.info.id === "string" &&
        Array.isArray(item.models)
      )
    })
  )
}

// The day's promotion, if any, in place of the one a model had.
function promoted(experimental: Model.Info["experimental"], promotion: Model.Promotion | undefined) {
  const { promotion: _, ...rest } = experimental ?? {}
  const next = promotion ? { ...rest, promotion } : rest

  return Object.keys(next).length > 0 ? next : undefined
}

function applyDateCosts(snapshots: readonly Snapshot[], overrides: readonly DateCost[], today: string) {
  if (overrides.length === 0) return snapshots
  const byProvider = new Map<string, Map<string, DateCost["cases"][number]>>()
  for (const override of overrides) {
    const matched = override.cases.find((item) => !item.date || matchesDate(item.date, today))
    if (!matched) continue
    const models = byProvider.get(override.providerID) ?? new Map<string, DateCost["cases"][number]>()
    models.set(override.modelID, matched)
    byProvider.set(override.providerID, models)
  }
  return snapshots.map((snapshot) => {
    const models = byProvider.get(snapshot.info.id)
    if (!models) return snapshot
    const priced = (list: readonly Model.Info[]) =>
      list.map((model) => {
        const updated = models.get(model.id)
        return updated
          ? { ...model, cost: updated.cost, experimental: promoted(model.experimental, updated.promotion) }
          : model
      })
    return {
      ...snapshot,
      models: priced(snapshot.models),
      ...(snapshot.speeds ? { speeds: priced(snapshot.speeds) } : {}),
    }
  })
}

export const decodeCompiledSnapshot = (compiled: CompiledSnapshot, today = utcDay()) =>
  Effect.promise(async () =>
    applyDateCosts((await gunzipJson(compiled.base)) as readonly Snapshot[], compiled.dateCosts, today),
  )

// Bundled snapshot of the catalog at `catalogPath`, committed at
// packages/core/src/models-dev/snapshot.txt and refreshed via
// `bun run script/update-models-snapshot.ts`. Production builds pre-normalize
// and gzip it into `models-dev/bundled.ts`, while dev and tests decode the raw
// snapshot directly. Cached once per isolate (invalidated on UTC day rollover
// for date-scoped promo prices) because one isolate can host many runtimes
// (Cloudflare colocates Durable Object instances).
const bundledCache: { day?: string; value?: readonly Snapshot[] } = {}
const bundledSnapshot = Effect.suspend(() => {
  const day = utcDay()
  if (bundledCache.day !== day) {
    bundledCache.day = day
    bundledCache.value = undefined
  }
  if (bundledCache.value) return Effect.succeed(bundledCache.value)
  const load = typeof bundled === "string" ? decodeSnapshot(bundled) : decodeCompiledSnapshot(bundled, day)
  return load.pipe(Effect.tap((snapshot) => Effect.sync(() => (bundledCache.value = snapshot))))
})

// Versioned so an entry cached for another catalog query or format is never read: v1 was the v1 API, v2 had no
// realtime models, v3 no embedding or transcription models, v4 stored raw JSON bodies, v5 had no speeds, v6 no promotions.
export const cacheKey = (source: string | undefined) =>
  source === undefined ? "models-dev:v7:catalog" : `models-dev:v7:catalog:${Hash.fast(source)}`

export const bodyDigest = (text: string) => Hash.sha256(text)

const metaEntry = (updatedAt: number, version: string, digest?: string, etag?: string): typeof CacheMeta.Type => ({
  updatedAt,
  version,
  ...(digest ? { digest } : {}),
  ...(etag ? { etag } : {}),
})

export const layer = (options?: Options) =>
  Layer.effect(
    Service,
    Effect.gen(function* () {
      const fs = yield* FSUtil.Service
      const bus = yield* Bus.Service
      const app = yield* App.Service
      const kv = yield* KV.Service
      const global = yield* Global.Service
      const http = (yield* HttpClient.HttpClient).pipe(
        HttpClient.retryTransient({
          retryOn: "errors-and-responses",
          times: 2,
          schedule: Schedule.exponential(200).pipe(Schedule.jittered),
        }),
      )

      // OpenRho is a hard fork: it never fetches a catalog from upstream's servers. It renews the list this build
      // shipped from a URL the user set (OPENRHO_MODELS_URL), or else from our own address.
      const own = options?.url || undefined
      const house = own || options?.file || options?.fetch === false ? undefined : options?.house
      const source = own ?? house
      const fetch = (options?.fetch ?? true) && source !== undefined
      const useKV = !options?.file
      // Our own address is told nothing about who asks.
      const userAgent = house ? "openrho" : App.useragent(app)
      const key = cacheKey(source)
      const metaKey = `${key}:meta`
      const ttl = house ? Duration.hours(24) : Duration.minutes(5)
      // The one switch, read from the person's own settings and the organization's, so a project's folder can't turn it
      // back on. Off in any one of them is off.
      const directory = options?.settings ?? global.config
      const managed = options?.managed ?? ConfigDiscovery.systemDirectory()
      const allowed = house
        ? Effect.forEach(
            [
              ...[directory, managed].flatMap((folder) => ConfigDiscovery.names.map((name) => path.join(folder, name))),
              ...(options?.settingsFile ? [options.settingsFile] : []),
            ],
            (file) => fs.readFileStringSafe(file).pipe(Effect.orElseSucceed(() => undefined)),
          ).pipe(
            Effect.map((texts) =>
              [...texts, options?.settingsContent].every((text) => {
                const value = decodeSwitch(parse(text ?? "", [], { allowTrailingComma: true }))
                return Option.isNone(value) || value.value.model_list_updates
              }),
            ),
          )
        : Effect.succeed(true)
      let following = true
      const lock = Semaphore.makeUnsafe(1)

      // Free the multi-MB rows cached under earlier keys.
      yield* Effect.forEach(
        ["models-dev:", "models-dev:v2:", "models-dev:v3:", "models-dev:v4:", "models-dev:v5:", "models-dev:v6:"].map(
          (prefix) => key.replace("models-dev:v7:", prefix),
        ),
        (old) => Effect.andThen(kv.remove(old), kv.remove(`${old}:meta`)),
        { discard: true },
      )

      // Hand a refreshed catalog straight to populate() without rereading KV or re-normalizing,
      // and keep working when KV rejects the payload (e.g. DO SQLite row limits).
      const memory: {
        pending?: {
          readonly snapshots: readonly Snapshot[]
          readonly dateCosts: readonly DateCost[]
        }
        meta?: typeof CacheMeta.Type
      } = {}

      const consumePending = () => {
        const pending = memory.pending
        if (!pending) return
        memory.pending = undefined
        return applyDateCosts(pending.snapshots, pending.dateCosts, utcDay())
      }

      const evictCache = () => Effect.andThen(kv.remove(key), kv.remove(metaKey))

      const loadFromCache = Effect.fnUntraced(function* () {
        if (!useKV) return
        const value = yield* kv.get(key)
        if (value === undefined) return
        const cached = Schema.decodeUnknownOption(Cache)(value)
        if (Option.isNone(cached) || cached.value.version !== app.version) {
          yield* evictCache()
          return
        }
        const parsed = yield* Effect.tryPromise(() => gunzipJson(cached.value.base)).pipe(
          Effect.orElseSucceed(() => undefined),
        )
        if (!isSnapshotArray(parsed)) {
          yield* evictCache()
          return
        }
        return applyDateCosts(parsed, cached.value.dateCosts, utcDay())
      })

      const fetchApi = Effect.fn("ModelsDev.fetchApi")(function* (etag?: string) {
        const request = (path: string) =>
          HttpClientRequest.get(`${source}${path}`).pipe(
            HttpClientRequest.setHeader("User-Agent", userAgent),
            HttpClientRequest.setHeaders(etag ? { "If-None-Match": etag } : {}),
            http.execute,
            Effect.flatMap((res) =>
              etag && res.status === 304
                ? Effect.undefined
                : HttpClientResponse.filterStatusOk(res).pipe(
                    Effect.flatMap((ok) =>
                      Effect.map(house ? limitedText(ok) : ok.text, (text) => ({ text, etag: ok.headers.etag })),
                    ),
                  ),
            ),
            Effect.timeout("10 seconds"),
          )
        // HttpClient sends trace headers by default; our address gets none.
        if (house)
          return yield* request("api.json").pipe(Effect.provideService(HttpClient.TracerPropagationEnabled, false))
        return yield* request(catalogPath).pipe(
          // A custom mirror may only serve the v1 catalog, which is converted when decoded.
          Effect.catchIf(
            (error) => HttpClientError.isHttpClientError(error) && error.response?.status === 404,
            () => request("/api.json"),
          ),
        )
      })

      const tryKV = <A, E>(message: string, effect: Effect.Effect<A, E>) =>
        effect.pipe(
          Effect.as(true),
          Effect.catchCauseIf(
            (cause) => !Cause.hasInterruptsOnly(cause),
            (cause) => Effect.logWarning(message, { cause }).pipe(Effect.as(false)),
          ),
        )

      // Best-effort: a cache-write failure must never kill catalog population
      // (Durable Object SQLite caps values below the full catalog size); a boot
      // without a cache hit just refetches.
      const writeCache = Effect.fn("ModelsDev.writeCache")(function* (
        snapshots: readonly Snapshot[],
        dateCosts: readonly DateCost[],
        etag: string | undefined,
        digest: string,
      ) {
        const entry = metaEntry(yield* Clock.currentTimeMillis, app.version, digest, etag)
        const ok = yield* tryKV(
          "Failed to cache models.dev catalog",
          Effect.tryPromise(() => gzipJson(snapshots)).pipe(
            Effect.flatMap((base) =>
              kv.set(key, { updatedAt: entry.updatedAt, digest, version: app.version, base, dateCosts }),
            ),
            Effect.andThen(kv.set(metaKey, entry)),
          ),
        )
        memory.meta = ok ? undefined : entry
      })

      const populate = Effect.fn("ModelsDev.populate")(function* () {
        const fromFile = options?.file
          ? yield* fs.readJson(options.file).pipe(
              Effect.flatMap(Schema.decodeUnknownEffect(Catalog)),
              Effect.orElseSucceed(() => undefined),
            )
          : undefined
        if (fromFile) return yield* normalize(fromFile)
        if (!(yield* allowed)) return options?.snapshot === false ? [] : ((yield* bundledSnapshot) ?? [])
        const pending = useKV ? consumePending() : undefined
        if (pending) return pending
        const cached = yield* loadFromCache()
        if (cached) return cached
        const bundled = options?.snapshot === false ? undefined : yield* bundledSnapshot
        if (bundled) return bundled
        if (!fetch) return []
        return yield* lock.withPermit(
          Effect.gen(function* () {
            const stored = (useKV ? consumePending() : undefined) ?? (yield* loadFromCache())
            if (stored) return stored
            const response = yield* fetchApi()
            if (!response) return []
            const catalog = yield* decodeCatalog(response.text)
            if (Object.keys(catalog).length === 0) return []
            const dateCosts: DateCost[] = []
            const snapshots = yield* normalize(catalog, dateCosts)
            yield* writeCache(snapshots, dateCosts, response.etag, bodyDigest(response.text))
            return applyDateCosts(snapshots, dateCosts, utcDay())
          }),
        )
      }, Effect.orDie)

      const [cached, invalidate] = yield* Effect.cachedInvalidateWithTTL(populate(), Duration.infinity)
      const get = (speeds = false, promotions = false) =>
        cached.pipe(Effect.map((snapshots) => view(snapshots, speeds, promotions)))

      const check = Effect.fn("ModelsDev.refresh")(function* (force: boolean, start: boolean) {
        yield* lock
          .withPermit(
            Effect.gen(function* () {
              const on = yield* allowed
              if (on !== following) {
                following = on
                memory.pending = undefined
                yield* invalidate
                yield* bus.publish(ModelsDev.Event.Refreshed, {}, { global: true })
              }
              if (!on || source === undefined) return
              const kvMeta = memory.meta
                ? undefined
                : Option.getOrUndefined(
                    Schema.decodeUnknownOption(CacheMeta)((yield* kv.get(metaKey)) ?? (yield* kv.get(key))),
                  )
              const stored = memory.meta ?? (kvMeta?.version === app.version ? kvMeta : undefined)
              if (
                !force &&
                !start &&
                stored &&
                (yield* Clock.currentTimeMillis) - stored.updatedAt < Duration.toMillis(ttl)
              )
                return
              // Only revalidate with ETag when a digest backs the cached body, so a 304 can't preserve an empty cache.
              const response = yield* fetchApi(!force && stored?.digest ? stored.etag : undefined)
              const digest = response ? bodyDigest(response.text) : undefined
              // Skip invalidation and Refreshed for a byte-identical or 304 response.
              if (!force && stored && (!response || stored.digest === digest)) {
                memory.pending = undefined
                const entry = metaEntry(
                  yield* Clock.currentTimeMillis,
                  app.version,
                  stored.digest,
                  response?.etag ?? stored.etag,
                )
                if (memory.meta) {
                  memory.meta = entry
                  return
                }
                yield* tryKV("Failed to cache models.dev metadata", kv.set(metaKey, entry))
                return
              }
              if (!response || !digest) return
              const catalog = yield* decodeCatalog(response.text)
              if (Object.keys(catalog).length === 0) {
                yield* Effect.logWarning("Ignored empty models.dev catalog")
                return
              }
              const dateCosts: DateCost[] = []
              const listed = yield* normalize(catalog, dateCosts)
              const snapshots = house ? fromHouse(yield* bundledSnapshot, listed) : listed
              if (!snapshots) {
                yield* Effect.logDebug("Ignored a models list that is not whole")
                return
              }
              const dated = house
                ? dateCosts.filter(
                    (item) => Schema.is(DateCostSchema)(item) && item.cases.every((entry) => priced(entry.cost)),
                  )
                : dateCosts
              yield* writeCache(snapshots, dated, response.etag, digest)
              memory.pending = { snapshots, dateCosts: dated }
              yield* invalidate
              yield* bus.publish(ModelsDev.Event.Refreshed, {}, { global: true })
            }),
          )
          .pipe(
            Effect.catchCause((cause) => {
              if (Cause.hasInterruptsOnly(cause)) return Effect.interrupt
              // Without our list the shipped one is used, which is no fault the person has to hear about.
              if (house) return Effect.logDebug("Kept the models list", { cause })
              return Effect.logError("Failed to fetch models.dev", { cause })
            }),
          )
      })
      const refresh = (force = false) => check(force, false)

      if (fetch && !process.argv.includes("--get-yargs-completions"))
        yield* Effect.forkScoped(
          check(false, house !== undefined).pipe(
            Effect.andThen(Effect.sleep(ttl).pipe(Effect.andThen(refresh()), Effect.forever)),
            Effect.ignore,
          ),
        )

      return Service.of({ get, refresh })
    }),
  )

export function configured(options?: Options) {
  return makeGlobalNode({
    service: Service,
    layer: layer(options),
    deps: [FSUtil.node, Bus.node, App.node, KV.node, Global.node, httpClient],
  })
}

export const node = configured()

export * as ModelsDev from "./models-dev.js"
