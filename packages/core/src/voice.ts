export * as Voice from "./voice.js"

import { type AIError } from "@opencode/ai/effect"
import {
  Realtime,
  type RealtimeEngine,
  type RealtimeSession,
  type RealtimeTransport,
  type RealtimeTransportInput,
  type RealtimeTransportType,
} from "@opencode/ai/experimental"
import { makeLocationNode } from "@opencode/util/effect/app-node"
import { Context, Effect, Layer, Redacted, Schema } from "effect"
import { HttpClient } from "effect/http"
import { Credential } from "./credential.js"
import { AIHttpClient, aiHttpClient } from "./effect/app-node-platform.js"
import { Integration } from "./integration.js"
import { Model } from "./model.js"
import { ModelsDev } from "./models-dev.js"

export interface ModelInfo {
  readonly model: string
  readonly name: string
  readonly engine: string
  readonly provider: string
  readonly transports: readonly RealtimeTransportType[]
  readonly available: boolean
}

export interface Models {
  readonly models: readonly ModelInfo[]
  readonly default?: string
}

export interface SessionInput {
  readonly model: string
  readonly session?: RealtimeSession
  readonly transport: RealtimeTransportInput
}

export class InvalidRequestError extends Schema.TaggedError<InvalidRequestError>()("Voice.InvalidRequestError", {
  message: Schema.String,
}) {}

export class UnavailableError extends Schema.TaggedError<UnavailableError>()("Voice.UnavailableError", {
  message: Schema.String,
  service: Schema.optional(Schema.String),
}) {}

export type Error = InvalidRequestError | UnavailableError

export interface Interface {
  readonly models: () => Effect.Effect<Models>
  readonly session: (input: SessionInput) => Effect.Effect<RealtimeTransport, Error>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/Voice") {}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const http = yield* AIHttpClient
    const integrations = yield* Integration.Service
    const modelService = yield* Model.Service
    const modelsDev = yield* ModelsDev.Service

    // Integration lists the active credential first, then newer stored credentials, then non-empty env vars.
    const findConnection = (provider: string, methods: readonly string[] = ["key"]) =>
      integrations
        .get(Integration.ID.make(provider))
        .pipe(
          Effect.map((info) => info?.connections.find((item) => item.type === "env" || methods.includes(item.method))),
        )

    // Where an engine's sessions start: its provider, with the server's key.
    const source = Effect.fnUntraced(function* (engine: RealtimeEngine) {
      const connection = yield* findConnection(engine.provider)
      return connection && { provider: engine.provider, connection }
    })

    // Each engine's voice models from the provider that would start them, newest first. A provider with a connection
    // offers the realtime models its config leaves on, at the URL config gives them; one without lists models.dev's,
    // unavailable. models.dev says which voice API each model speaks.
    const offered = Effect.fnUntraced(function* () {
      const catalog = yield* modelsDev.get()
      const realtime = yield* modelService.available(["realtime"])
      const lists = yield* Effect.forEach(Realtime.engines, (engine) =>
        source(engine).pipe(
          Effect.map((found) => {
            const provider = found?.provider ?? engine.provider
            const voices = (catalog.find((item) => item.info.id === provider)?.voices ?? []).filter(
              (voice) => voice.api === engine.api,
            )
            const offer = (info: { readonly model: string; readonly name: string }, model?: Model.Info) => ({
              engine,
              found,
              model,
              info: { ...info, engine: engine.id, provider, transports: engine.transports, available: !!found },
            })
            if (!found)
              return voices
                .toSorted((a, b) => b.releaseDate.localeCompare(a.releaseDate))
                .map((voice) => offer({ model: voice.id, name: voice.name }))
            return realtime
              .filter((model) => model.providerID === provider && voices.some((voice) => voice.id === model.modelID))
              .map((model) => offer({ model: model.id, name: model.name }, model))
          }),
        ),
      )
      return lists.flat()
    })

    const models = Effect.fn("Voice.models")(function* () {
      const list = (yield* offered()).map((item) => item.info)
      const first = list.find((item) => item.available)?.model
      return first ? { models: list, default: first } : { models: list }
    })

    const session = Effect.fn("Voice.session")(function* (input: SessionInput) {
      const list = yield* offered()
      const offer = list.find((item) => item.info.model === input.model)
      if (!offer)
        return yield* new InvalidRequestError({
          message: `Unsupported voice model: ${input.model}. This server lists ${list.map((item) => item.info.model).join(", ") || "none"}.`,
        })

      const engine = offer.engine
      const found = offer.found
      const credential = found
        ? yield* integrations.connection
            .resolve(found.connection)
            .pipe(Effect.mapError((error) => new UnavailableError({ service: found.provider, message: error.message })))
        : undefined
      const access = found && credential && sessionAccess(credential)
      if (found === undefined || access === undefined)
        return yield* new UnavailableError({
          service: engine.provider,
          message: engine.id === "openai-live" ? missingLiveKeyMessage : missingKeyMessage[engine.provider],
        })

      return yield* Realtime.connect({
        engine,
        model: offer.model?.modelID ?? input.model,
        session: input.session,
        transport: input.transport,
        ...access,
      }).pipe(
        Effect.provideService(HttpClient.HttpClient, http),
        Effect.mapError(
          (error: AIError): Error =>
            error.reason._tag === "InvalidRequest" || error.reason._tag === "UnsupportedOperation"
              ? new InvalidRequestError({ message: error.message })
              : new UnavailableError({ message: error.message, service: found.provider }),
        ),
      )
    })

    return Service.of({ models, session })
  }),
)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [Integration.node, Model.node, ModelsDev.node, aiHttpClient],
})

/** What a credential starts a session with: a provider's API key, on its own API. */
const sessionAccess = (credential: Credential.Value) =>
  credential.type === "key" ? { apiKey: Redacted.make(credential.key) } : undefined

const missingLiveKeyMessage =
  "GPT-Live needs an OpenAI API key on the server (a stored key or OPENAI_API_KEY). ChatGPT sign-in can't start voice sessions."

const missingKeyMessage = {
  openai:
    "Voice needs an OpenAI API key on the server (a stored key or OPENAI_API_KEY). ChatGPT sign-in can't start voice sessions.",
  xai: "Voice needs an xAI API key on the server (a stored key or XAI_API_KEY).",
  google:
    "Voice needs a Google API key on the server (a stored key, GEMINI_API_KEY, GOOGLE_GENERATIVE_AI_API_KEY, or GOOGLE_API_KEY).",
} as const
