export * as Provider from "./provider.js"

import { Context, Effect, Layer, Option, Schema, Stream, Struct } from "effect"
import { Provider } from "@openrho/schema/provider"
import { Model } from "@openrho/schema/model"
import { makeLocationNode } from "@openrho/util/effect/app-node"
import { HttpTimeout, type LanguageModel } from "@openrho/ai/effect"
import { Npm } from "@openrho/util/npm"
import type { DeepMutable } from "./schema.js"
import { importModule, resolveModule } from "@openrho/util/runtime-import"
import { Bus } from "./bus.js"
import { Integration } from "./integration.js"
import { State } from "./state.js"
import { IntegrationConnection } from "./integration/connection.js"
import { Credential } from "@openrho/schema/credential"
import { Location } from "./location.js"
import { freeze } from "immer"
import { AISDKNative } from "./aisdk-native.js"

export { AISDK_PREFIX, aisdk, isAISDK, mergeHeaders, mergeOverlay, packageName } from "./aisdk-native.js"

export const ID = Provider.ID
export type ID = typeof ID.Type

export class LoadError extends Schema.TaggedError<LoadError>()("Provider.LoadError", {
  package: Schema.String,
  cause: Schema.Defect(),
}) {}

const packages = new Map<string, Promise<unknown>>()
const builtins = new Map<string, () => Promise<unknown>>([
  ["@openrho/ai/providers/alibaba", () => import("@openrho/ai/providers/alibaba")],
  ["@openrho/ai/providers/alibaba/chat", () => import("@openrho/ai/providers/alibaba/chat")],
  ["@openrho/ai/providers/alibaba/messages", () => import("@openrho/ai/providers/alibaba/messages")],
  ["@openrho/ai/providers/alibaba/responses", () => import("@openrho/ai/providers/alibaba/responses")],
  ["@openrho/ai/providers/alibaba/images", () => import("@openrho/ai/providers/alibaba/images")],
  ["@openrho/ai/providers/alibaba/embeddings", () => import("@openrho/ai/providers/alibaba/embeddings")],
  ["@openrho/ai/providers/amazon-bedrock", () => import("@openrho/ai/providers/amazon-bedrock")],
  ["@openrho/ai/providers/amazon-bedrock/mantle", () => import("@openrho/ai/providers/amazon-bedrock/mantle")],
  [
    "@openrho/ai/providers/amazon-bedrock/mantle/chat",
    () => import("@openrho/ai/providers/amazon-bedrock/mantle/chat"),
  ],
  [
    "@openrho/ai/providers/amazon-bedrock/mantle/messages",
    () => import("@openrho/ai/providers/amazon-bedrock/mantle/messages"),
  ],
  [
    "@openrho/ai/providers/amazon-bedrock/mantle/responses",
    () => import("@openrho/ai/providers/amazon-bedrock/mantle/responses"),
  ],
  ["@openrho/ai/providers/anthropic", () => import("@openrho/ai/providers/anthropic")],
  ["@openrho/ai/providers/anthropic-compatible", () => import("@openrho/ai/providers/anthropic-compatible")],
  ["@openrho/ai/providers/azure", () => import("@openrho/ai/providers/azure")],
  ["@openrho/ai/providers/azure/chat", () => import("@openrho/ai/providers/azure/chat")],
  ["@openrho/ai/providers/azure/responses", () => import("@openrho/ai/providers/azure/responses")],
  ["@openrho/ai/providers/azure/images", () => import("@openrho/ai/providers/azure/images")],
  ["@openrho/ai/providers/azure/embeddings", () => import("@openrho/ai/providers/azure/embeddings")],
  ["@openrho/ai/providers/azure/messages", () => import("@openrho/ai/providers/azure/messages")],
  ["@openrho/ai/providers/baseten", () => import("@openrho/ai/providers/baseten")],
  ["@openrho/ai/providers/baseten/decisions", () => import("@openrho/ai/providers/baseten/decisions")],
  ["@openrho/ai/providers/byteplus/videos", () => import("@openrho/ai/providers/byteplus/videos")],
  ["@openrho/ai/providers/cerebras", () => import("@openrho/ai/providers/cerebras")],
  ["@openrho/ai/providers/cloudflare-ai-gateway", () => import("@openrho/ai/providers/cloudflare-ai-gateway")],
  [
    "@openrho/ai/providers/cloudflare-ai-gateway/decisions",
    () => import("@openrho/ai/providers/cloudflare-ai-gateway/decisions"),
  ],
  ["@openrho/ai/providers/cloudflare-workers-ai", () => import("@openrho/ai/providers/cloudflare-workers-ai")],
  [
    "@openrho/ai/providers/cloudflare-workers-ai/decisions",
    () => import("@openrho/ai/providers/cloudflare-workers-ai/decisions"),
  ],
  [
    "@openrho/ai/providers/cloudflare-workers-ai/images",
    () => import("@openrho/ai/providers/cloudflare-workers-ai/images"),
  ],
  ["@openrho/ai/providers/cohere", () => import("@openrho/ai/providers/cohere")],
  ["@openrho/ai/providers/cohere/chat", () => import("@openrho/ai/providers/cohere/chat")],
  ["@openrho/ai/providers/cohere/embeddings", () => import("@openrho/ai/providers/cohere/embeddings")],
  ["@openrho/ai/providers/deepgram/transcriptions", () => import("@openrho/ai/providers/deepgram/transcriptions")],
  ["@openrho/ai/providers/deepinfra", () => import("@openrho/ai/providers/deepinfra")],
  ["@openrho/ai/providers/deepinfra/embeddings", () => import("@openrho/ai/providers/deepinfra/embeddings")],
  ["@openrho/ai/providers/deepseek", () => import("@openrho/ai/providers/deepseek")],
  ["@openrho/ai/providers/digitalocean", () => import("@openrho/ai/providers/digitalocean")],
  ["@openrho/ai/providers/digitalocean/decisions", () => import("@openrho/ai/providers/digitalocean/decisions")],
  ["@openrho/ai/providers/digitalocean/embeddings", () => import("@openrho/ai/providers/digitalocean/embeddings")],
  ["@openrho/ai/providers/digitalocean/images", () => import("@openrho/ai/providers/digitalocean/images")],
  ["@openrho/ai/providers/digitalocean/responses", () => import("@openrho/ai/providers/digitalocean/responses")],
  ["@openrho/ai/providers/fireworks", () => import("@openrho/ai/providers/fireworks")],
  ["@openrho/ai/providers/fireworks/embeddings", () => import("@openrho/ai/providers/fireworks/embeddings")],
  ["@openrho/ai/providers/google", () => import("@openrho/ai/providers/google")],
  ["@openrho/ai/providers/google/decisions", () => import("@openrho/ai/providers/google/decisions")],
  ["@openrho/ai/providers/google/interactions", () => import("@openrho/ai/providers/google/interactions")],
  ["@openrho/ai/providers/google/embeddings", () => import("@openrho/ai/providers/google/embeddings")],
  ["@openrho/ai/providers/google/images", () => import("@openrho/ai/providers/google/images")],
  ["@openrho/ai/providers/google/speech", () => import("@openrho/ai/providers/google/speech")],
  ["@openrho/ai/providers/google/transcriptions", () => import("@openrho/ai/providers/google/transcriptions")],
  ["@openrho/ai/providers/google/videos", () => import("@openrho/ai/providers/google/videos")],
  ["@openrho/ai/providers/google-vertex", () => import("@openrho/ai/providers/google-vertex")],
  ["@openrho/ai/providers/google-vertex/chat", () => import("@openrho/ai/providers/google-vertex/chat")],
  ["@openrho/ai/providers/google-vertex/gemini", () => import("@openrho/ai/providers/google-vertex/gemini")],
  [
    "@openrho/ai/providers/google-vertex/interactions",
    () => import("@openrho/ai/providers/google-vertex/interactions"),
  ],
  ["@openrho/ai/providers/google-vertex/messages", () => import("@openrho/ai/providers/google-vertex/messages")],
  ["@openrho/ai/providers/google-vertex/mistral", () => import("@openrho/ai/providers/google-vertex/mistral")],
  ["@openrho/ai/providers/google-vertex/responses", () => import("@openrho/ai/providers/google-vertex/responses")],
  ["@openrho/ai/providers/google-vertex/embeddings", () => import("@openrho/ai/providers/google-vertex/embeddings")],
  ["@openrho/ai/providers/google-vertex/images", () => import("@openrho/ai/providers/google-vertex/images")],
  ["@openrho/ai/providers/google-vertex/speech", () => import("@openrho/ai/providers/google-vertex/speech")],
  [
    "@openrho/ai/providers/google-vertex/transcriptions",
    () => import("@openrho/ai/providers/google-vertex/transcriptions"),
  ],
  ["@openrho/ai/providers/google-vertex-messages", () => import("@openrho/ai/providers/google-vertex-messages")],
  ["@openrho/ai/providers/groq", () => import("@openrho/ai/providers/groq")],
  ["@openrho/ai/providers/meta", () => import("@openrho/ai/providers/meta")],
  ["@openrho/ai/providers/meta/chat", () => import("@openrho/ai/providers/meta/chat")],
  ["@openrho/ai/providers/meta/images", () => import("@openrho/ai/providers/meta/images")],
  ["@openrho/ai/providers/meta/messages", () => import("@openrho/ai/providers/meta/messages")],
  ["@openrho/ai/providers/meta/responses", () => import("@openrho/ai/providers/meta/responses")],
  ["@openrho/ai/providers/minimax", () => import("@openrho/ai/providers/minimax")],
  ["@openrho/ai/providers/minimax/chat", () => import("@openrho/ai/providers/minimax/chat")],
  ["@openrho/ai/providers/minimax/images", () => import("@openrho/ai/providers/minimax/images")],
  ["@openrho/ai/providers/minimax/messages", () => import("@openrho/ai/providers/minimax/messages")],
  ["@openrho/ai/providers/minimax/responses", () => import("@openrho/ai/providers/minimax/responses")],
  ["@openrho/ai/providers/minimax/videos", () => import("@openrho/ai/providers/minimax/videos")],
  ["@openrho/ai/providers/mistral", () => import("@openrho/ai/providers/mistral")],
  ["@openrho/ai/providers/moonshot", () => import("@openrho/ai/providers/moonshot")],
  ["@openrho/ai/providers/moonshot/chat", () => import("@openrho/ai/providers/moonshot/chat")],
  ["@openrho/ai/providers/moonshot/messages", () => import("@openrho/ai/providers/moonshot/messages")],
  ["@openrho/ai/providers/moonshot/responses", () => import("@openrho/ai/providers/moonshot/responses")],
  ["@openrho/ai/providers/openai", () => import("@openrho/ai/providers/openai")],
  ["@openrho/ai/providers/openai/chat", () => import("@openrho/ai/providers/openai/chat")],
  ["@openrho/ai/providers/openai/decisions", () => import("@openrho/ai/providers/openai/decisions")],
  ["@openrho/ai/providers/openai/responses", () => import("@openrho/ai/providers/openai/responses")],
  ["@openrho/ai/providers/openai/speech", () => import("@openrho/ai/providers/openai/speech")],
  ["@openrho/ai/providers/openai/transcriptions", () => import("@openrho/ai/providers/openai/transcriptions")],
  ["@openrho/ai/providers/openai/images", () => import("@openrho/ai/providers/openai/images")],
  ["@openrho/ai/providers/openai/embeddings", () => import("@openrho/ai/providers/openai/embeddings")],
  ["@openrho/ai/providers/openai-compatible", () => import("@openrho/ai/providers/openai-compatible")],
  [
    "@openrho/ai/providers/openai-compatible/responses",
    () => import("@openrho/ai/providers/openai-compatible/responses"),
  ],
  ["@openrho/ai/providers/openai-compatible/images", () => import("@openrho/ai/providers/openai-compatible/images")],
  [
    "@openrho/ai/providers/openai-compatible/decisions",
    () => import("@openrho/ai/providers/openai-compatible/decisions"),
  ],
  [
    "@openrho/ai/providers/openai-compatible/embeddings",
    () => import("@openrho/ai/providers/openai-compatible/embeddings"),
  ],
  ["@openrho/ai/providers/openai-compatible/speech", () => import("@openrho/ai/providers/openai-compatible/speech")],
  [
    "@openrho/ai/providers/openai-compatible/transcriptions",
    () => import("@openrho/ai/providers/openai-compatible/transcriptions"),
  ],
  [
    "@openrho/ai/providers/openai-compatible-responses",
    () => import("@openrho/ai/providers/openai-compatible-responses"),
  ],
  ["@openrho/ai/providers/openrouter", () => import("@openrho/ai/providers/openrouter")],
  ["@openrho/ai/providers/openrouter/decisions", () => import("@openrho/ai/providers/openrouter/decisions")],
  ["@openrho/ai/providers/openrouter/embeddings", () => import("@openrho/ai/providers/openrouter/embeddings")],
  ["@openrho/ai/providers/openrouter/images", () => import("@openrho/ai/providers/openrouter/images")],
  ["@openrho/ai/providers/openrouter/videos", () => import("@openrho/ai/providers/openrouter/videos")],
  ["@openrho/ai/providers/openrouter/responses", () => import("@openrho/ai/providers/openrouter/responses")],
  ["@openrho/ai/providers/togetherai", () => import("@openrho/ai/providers/togetherai")],
  ["@openrho/ai/providers/typesafe-ai/decisions", () => import("@openrho/ai/providers/typesafe-ai/decisions")],
  ["@openrho/ai/providers/venice", () => import("@openrho/ai/providers/venice")],
  ["@openrho/ai/providers/venice/responses", () => import("@openrho/ai/providers/venice/responses")],
  ["@openrho/ai/providers/volcengine/videos", () => import("@openrho/ai/providers/volcengine/videos")],
  ["@openrho/ai/providers/vercel-ai-gateway", () => import("@openrho/ai/providers/vercel-ai-gateway")],
  ["@openrho/ai/providers/vercel-ai-gateway/chat", () => import("@openrho/ai/providers/vercel-ai-gateway/chat")],
  [
    "@openrho/ai/providers/vercel-ai-gateway/messages",
    () => import("@openrho/ai/providers/vercel-ai-gateway/messages"),
  ],
  [
    "@openrho/ai/providers/vercel-ai-gateway/responses",
    () => import("@openrho/ai/providers/vercel-ai-gateway/responses"),
  ],
  [
    "@openrho/ai/providers/vercel-ai-gateway/decisions",
    () => import("@openrho/ai/providers/vercel-ai-gateway/decisions"),
  ],
  ["@openrho/ai/providers/vercel-ai-gateway/images", () => import("@openrho/ai/providers/vercel-ai-gateway/images")],
  [
    "@openrho/ai/providers/vercel-ai-gateway/embeddings",
    () => import("@openrho/ai/providers/vercel-ai-gateway/embeddings"),
  ],
  ["@openrho/ai/providers/xai", () => import("@openrho/ai/providers/xai")],
  ["@openrho/ai/providers/xai/images", () => import("@openrho/ai/providers/xai/images")],
  ["@openrho/ai/providers/xai/videos", () => import("@openrho/ai/providers/xai/videos")],
  ["@openrho/ai/providers/zai", () => import("@openrho/ai/providers/zai")],
  ["@openrho/ai/providers/zai/chat", () => import("@openrho/ai/providers/zai/chat")],
  ["@openrho/ai/providers/zai/images", () => import("@openrho/ai/providers/zai/images")],
  ["@openrho/ai/providers/zai-coding-plan", () => import("@openrho/ai/providers/zai-coding-plan")],
  ["@openrho/ai/providers/zai-coding-plan/chat", () => import("@openrho/ai/providers/zai-coding-plan/chat")],
  ["@openrho/ai/providers/zai-coding-plan/messages", () => import("@openrho/ai/providers/zai-coding-plan/messages")],
  [
    "@openrho/ai/providers/zai-coding-plan/responses",
    () => import("@openrho/ai/providers/zai-coding-plan/responses"),
  ],
])

/** Native `@openrho/ai/providers/*` entrypoints bundled with Core and loadable by name from config. */
export const builtinPackages: ReadonlySet<string> = new Set(builtins.keys())

/** What a provider package path exports: `model(modelID, settings)`. */
export interface Package {
  readonly model: (modelID: string, settings: Readonly<Record<string, unknown>>) => LanguageModel
}

export const loadPackage = Effect.fn("Provider.loadPackage")(function* (input: string, npm?: Npm.Interface) {
  const specifier = AISDKNative.packageName(input)
  const builtin = builtins.get(specifier)
  if (builtin) return yield* importPackage(specifier, specifier, builtin)
  const resolved = yield* Effect.sync(() => {
    if (specifier.startsWith("file://") || specifier.startsWith("@openrho/ai/")) return specifier
    try {
      return import.meta.resolve(specifier)
    } catch {
      return undefined
    }
  })
  if (resolved) return yield* importPackage(specifier, resolved)
  if (!npm) {
    return yield* new LoadError({
      package: specifier,
      cause: new Error(`Provider package ${specifier} is not installed`),
    })
  }
  const parts = specifier.split("/")
  const root = specifier.startsWith("@") ? parts.slice(0, 2).join("/") : (parts[0] ?? specifier)
  const installed = yield* npm.add(root).pipe(Effect.mapError((cause) => new LoadError({ package: specifier, cause })))
  const entrypoint = yield* Effect.try({
    try: () => resolveModule(specifier, installed.directory),
    catch: (cause) => new LoadError({ package: specifier, cause }),
  })
  return yield* importPackage(specifier, entrypoint)
})

const settingsKeys = Struct.keys(Provider.Settings.schema.fields)
const providerOnlyKeys = settingsKeys.filter((key) => !(key in Model.Settings.schema.fields))

/** The provider options: every settings key OpenRho doesn't read itself. */
export function nativeSettings(settings: Settings) {
  return Struct.omit(settings, settingsKeys)
}

/** Settings a model inherits from its provider. */
export function modelSettings(settings: Settings | undefined) {
  return settings && Struct.omit(settings, providerOnlyKeys)
}

const decodeTimeout = Schema.decodeUnknownOption(HttpTimeout)

/** Applied to `headerTimeout` when provider settings leave it unset or invalid. */
export const DEFAULT_TIMEOUT_MS = 300_000

/**
 * Replaces `DEFAULT_TIMEOUT_MS` for model families that can send no response headers for minutes: Gemini while it
 * thinks before a large tool call, and DeepSeek while a request waits in its queue.
 */
export const LONG_HEADER_TIMEOUT_MS = 600_000
const longHeaderFamilies = ["gemini", "deepseek"]

/**
 * Applied to `chunkTimeout` when provider settings leave it unset or invalid. Some providers, such as DeepSeek, have
 * specifically asked clients to allow at least 15 minutes, because their models can stream nothing for minutes while
 * they reason.
 */
export const DEFAULT_CHUNK_TIMEOUT_MS = 900_000

/** One timeout setting without a default; invalid values are dropped. */
export function timeout(value: unknown) {
  return Option.getOrUndefined(decodeTimeout(value))
}

/**
 * Request timeouts from provider settings, resolved for every route. `timeout` has no default. The model's catalog
 * `family` (`gemini-pro`, `deepseek-flash`, ...) picks the `headerTimeout` default.
 */
export function timeouts(settings: Readonly<Record<string, unknown>>, family?: string) {
  return {
    timeout: timeout(settings.timeout),
    headerTimeout:
      timeout(settings.headerTimeout) ??
      (longHeaderFamilies.some((prefix) => family?.startsWith(prefix)) ? LONG_HEADER_TIMEOUT_MS : DEFAULT_TIMEOUT_MS),
    chunkTimeout: timeout(settings.chunkTimeout) ?? DEFAULT_CHUNK_TIMEOUT_MS,
  }
}

const decodeEncoding = Schema.decodeUnknownOption(Provider.Encoding)

/** Request body encoding from provider or model settings; invalid values are dropped. */
export function encoding(settings: Readonly<Record<string, unknown>>) {
  return Option.getOrUndefined(decodeEncoding(settings.encoding))
}

const decodeTls = Schema.decodeUnknownOption(Provider.Tls)

/** Client certificate from provider settings. An empty `cert` or `key`, such as a missing `{file:}`, leaves it unset. */
export function tls(settings: Readonly<Record<string, unknown>>) {
  const value = Option.getOrUndefined(decodeTls(settings.tls))
  return value?.cert && value.key ? value : undefined
}

export const Request = Provider.Request
export type Request = Provider.Request

export const Compaction = Provider.Compaction
export type Compaction = Provider.Compaction

export const Cache = Provider.Cache
export type Cache = Provider.Cache

export const Transport = Provider.Transport
export type Transport = Provider.Transport

export const Settings = Provider.Settings
export type Settings = Provider.Settings

export const Info = Provider.Info
export type Info = Provider.Info

export type MutableInfo = DeepMutable<Info>

export { Event } from "@openrho/schema/provider"

/** Provider metadata owns its drafts; model definitions remain immutable inputs. */
export type Definition = {
  readonly provider: Info
  readonly models: ReadonlyMap<Model.ID, Model.Info>
  readonly sourceConnection?: IntegrationConnection.Info
}

export interface Editor {
  readonly list: () => readonly Definition[]
  readonly get: (providerID: ID) => Definition | undefined
  readonly add: (definition: {
    readonly info: Info
    readonly models: readonly Model.Info[]
    readonly sourceConnection?: IntegrationConnection.Info
  }) => void
  readonly update: (providerID: ID, update: (provider: MutableInfo) => void) => void
  readonly remove: (providerID: ID) => void
  readonly models: {
    readonly set: (providerID: ID, models: readonly Model.Info[]) => void
    readonly update: (providerID: ID, modelID: Model.ID, update: (model: DeepMutable<Model.Info>) => void) => void
    readonly remove: (providerID: ID, modelID: Model.ID) => void
  }
}

export interface Snapshot {
  readonly records: ReadonlyMap<ID, Definition>
  readonly available: readonly Definition[]
  readonly providers: readonly Info[]
}

export interface Interface extends State.Transformable<Editor> {
  readonly get: (providerID: ID) => Effect.Effect<Info | undefined>
  readonly all: () => Effect.Effect<readonly Info[]>
  readonly available: () => Effect.Effect<readonly Info[]>
  /** Internal definition/access snapshot; raw model inventories never cross the HTTP API. */
  readonly snapshot: () => Effect.Effect<Snapshot>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/Provider") {}

// Every location references the same index for a shared immutable definition array.
const definitions = new WeakMap<readonly Model.Info[], Map<ID, ReadonlyMap<Model.ID, Model.Info>>>()
function index(providerID: ID, models: readonly Model.Info[]) {
  const indexes = definitions.get(models) ?? new Map<ID, ReadonlyMap<Model.ID, Model.Info>>()
  const cached = indexes.get(providerID)
  if (cached) return cached
  // Model shares these definitions without copying, so a foreign definition takes this provider's identity here.
  const result = freeze(
    new Map(models.map((model) => [model.id, model.providerID === providerID ? model : { ...model, providerID }])),
    true,
  )
  indexes.set(providerID, result)
  definitions.set(models, indexes)
  return result
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const bus = yield* Bus.Service
    const integrations = yield* Integration.Service
    const location = yield* Location.Service
    const state = State.create<
      Map<
        ID,
        {
          provider: MutableInfo
          models: ReadonlyMap<Model.ID, Model.Info>
          sourceConnection?: IntegrationConnection.Info
        }
      >,
      Editor
    >({
      name: "provider",
      initial: () => new Map(),
      editor: (records) => {
        const maps = new WeakSet<ReadonlyMap<Model.ID, Model.Info>>()
        const models = new WeakSet<Model.Info>()
        const entry = (id: ID) => {
          const current = records.get(id)
          if (current) return current
          const added = { provider: Info.empty(id) as MutableInfo, models: new Map<Model.ID, Model.Info>() }
          records.set(id, added)
          maps.add(added.models)
          return added
        }
        const writable = (id: ID) => {
          const record = entry(id)
          if (maps.has(record.models)) return record.models as Map<Model.ID, Model.Info>
          const owned = new Map(record.models)
          record.models = owned
          maps.add(owned)
          return owned
        }
        return {
          list: () => Array.from(records.values()),
          get: (id) => records.get(id),
          add: (definition) => {
            records.set(definition.info.id, {
              provider: structuredClone(definition.info) as MutableInfo,
              models: index(definition.info.id, definition.models),
              sourceConnection: definition.sourceConnection,
            })
          },
          update: (id, update) => {
            const record = entry(id)
            update(record.provider)
            record.provider.id = id
            AISDKNative.rewrite(record.provider, {
              builtins: builtinPackages,
              specifier: record.provider.package,
              providerID: id,
              canonical: record.provider.canonical,
            })
          },
          remove: (id) => {
            records.delete(id)
          },
          models: {
            set: (id, values) => {
              entry(id).models = index(id, values)
            },
            update: (providerID, modelID, update) => {
              const record = entry(providerID)
              const target = writable(providerID)
              const current = target.get(modelID)
              const model = // An earlier add/set can publish and freeze an owned model within this fold.
                (
                  current && models.has(current) && !Object.isFrozen(current)
                    ? current
                    : current
                      ? structuredClone(current)
                      : Model.Info.default(providerID, modelID)
                ) as DeepMutable<Model.Info>
              update(model)
              model.id = modelID
              model.providerID = providerID
              AISDKNative.rewrite(model, {
                builtins: builtinPackages,
                specifier: model.package ?? record.provider.package,
                providerID,
                canonical: model.canonical ?? record.provider.canonical,
                modelID: model.modelID ?? modelID,
              })
              models.add(model)
              target.set(modelID, model)
            },
            remove: (providerID, modelID) => {
              if (!records.has(providerID)) return
              writable(providerID).delete(modelID)
            },
          },
        }
      },
      notify: () => notify,
    })
    // Registrations may outlive a borrowed service layer; their later disposal must
    // not query dependencies that have already closed.
    yield* Effect.addFinalizer(() => State.shutdown(state.reload()))
    let cached: { records: Snapshot["records"]; value: Snapshot } | undefined
    const snapshot = Effect.fn("Provider.snapshot")(function* () {
      while (true) {
        const revision = integrations.revision()
        const records = state.get()
        // Connection presence decides availability; resolving OAuth tokens belongs to execution.
        const connections = yield* integrations.list()
        // Either fold can disable a plugin that also contributed to the other domain.
        if (revision !== integrations.revision() || records !== state.get()) continue
        const byID = new Map(connections.map((integration) => [integration.id, integration]))
        const available = Array.from(records.values()).filter((record) => {
          if (record.provider.activation === "disabled") return false
          const integration = byID.get(record.provider.integrationID ?? Integration.ID.make(record.provider.id))
          // Never combine the previous account's discovered endpoints/models with a new connection.
          if (
            record.sourceConnection &&
            IntegrationConnection.key(record.sourceConnection) !==
              IntegrationConnection.key(integration?.connections[0])
          )
            return false
          if (record.provider.activation === "enabled") return true
          if (integration?.connections.length) return true
          return record.provider.integrationID === undefined && !integration
        })
        // A credential change that leaves the same definitions available is not a catalog change.
        if (
          cached?.records === records &&
          cached.value.available.length === available.length &&
          cached.value.available.every((record, index) => record === available[index])
        )
          return cached.value
        const value = freeze({ records, available, providers: available.map((record) => record.provider) }, true)
        cached = { records, value }
        return value
      }
    })
    let published: Snapshot | undefined
    const notify: Effect.Effect<void> = Effect.gen(function* () {
      const value = yield* snapshot()
      if (value === published) return
      published = value
      yield* bus.publish(
        Provider.Event.Updated,
        {},
        {
          location: { directory: location.directory, workspaceID: location.workspaceID },
        },
      )
    })
    yield* bus.subscribe([Integration.Event.Updated, Credential.Event.Switched]).pipe(
      Stream.runForEach(() => notify),
      Effect.forkScoped({ startImmediately: true }),
    )
    return Service.of({
      transform: state.transform,
      reload: state.reload,
      get: Effect.fn("Provider.get")((id) => Effect.sync(() => freeze(state.get().get(id)?.provider, true))),
      all: Effect.fn("Provider.all")(() =>
        Effect.sync(() => Array.from(state.get().values(), (record) => freeze(record.provider, true))),
      ),
      available: Effect.fn("Provider.available")(() => snapshot().pipe(Effect.map((value) => value.providers))),
      snapshot,
    })
  }),
)

export const node = makeLocationNode({ service: Service, layer, deps: [Bus.node, Integration.node, Location.node] })

const importPackage = Effect.fn("Provider.importPackage")(function* (
  specifier: string,
  entrypoint: string,
  load = () => importModule(entrypoint),
) {
  const module = yield* Effect.tryPromise({
    try: () => {
      const existing = packages.get(entrypoint)
      if (existing) return existing
      const loaded = load()
      packages.set(entrypoint, loaded)
      return loaded
    },
    catch: (cause) => new LoadError({ package: specifier, cause }),
  })
  if (typeof module !== "object" || module === null || typeof (module as { model?: unknown }).model !== "function") {
    return yield* new LoadError({
      package: specifier,
      cause: new Error(`Provider package ${specifier} does not export model(modelID, settings)`),
    })
  }
  return module as Package
})
