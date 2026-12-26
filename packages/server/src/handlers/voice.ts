import { Location } from "@openrho/core/location"
import { LocationServiceMap } from "@openrho/core/location-service-map"
import { AbsolutePath } from "@openrho/core/schema"
import { Voice } from "@openrho/core/voice"
import { VoiceMakers } from "@openrho/core/voice-makers"
import {
  InvalidRequestError,
  ServiceUnavailableError,
  VoiceMakerBusyError,
  VoiceMakerCreditError,
  VoiceMakerDownError,
  VoiceMakerKeyError,
  VoiceMakerRequestError,
} from "@openrho/protocol/errors"
import { Global } from "@openrho/util/global"
import { Effect } from "effect"
import { HttpServerResponse } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"
import { locationErrors } from "../location"

/** One answer for each reason, with its own status, so a client can tell them apart without reading the words. */
const told = ({ code, message }: VoiceMakers.MakerError) => {
  switch (code) {
    case "no_key":
    case "key_refused":
      return new VoiceMakerKeyError({ code, message })
    case "no_credit":
      return new VoiceMakerCreditError({ code, message })
    case "busy":
      return new VoiceMakerBusyError({ code, message })
    case "too_long":
    case "unsupported":
      return new VoiceMakerRequestError({ code, message })
    case "maker_down":
      return new VoiceMakerDownError({ code, message })
  }
}

export const VoiceHandler = HttpApiBuilder.group(Api, "server.voice", (handlers) =>
  Effect.gen(function* () {
    const global = yield* Global.Service
    const locations = yield* LocationServiceMap.Service
    const services = locations.get(Location.Ref.make({ directory: AbsolutePath.make(global.config) }))
    return (
      handlers
        .handle(
          "voice.models",
          Effect.fn("server.voice.models")(
            function* () {
              const voice = yield* Voice.Service
              return { data: yield* voice.models() }
            },
            Effect.provide(services),
            locationErrors,
          ),
        )
        .handle(
          "voice.session",
          Effect.fn("server.voice.session")(
            function* (request) {
              const voice = yield* Voice.Service
              const transport = yield* voice
                .session(request.payload)
                .pipe(
                  Effect.mapError((error) =>
                    error._tag === "Voice.InvalidRequestError"
                      ? new InvalidRequestError({ message: error.message })
                      : new ServiceUnavailableError({ message: error.message, service: error.service }),
                  ),
                )
              return { data: { transport } }
            },
            Effect.provide(services),
            locationErrors,
          ),
        )
        .handle(
          "voice.makers",
          Effect.fn("server.voice.makers")(
            function* () {
              const voice = yield* VoiceMakers.Service
              return { data: { makers: yield* voice.makers() } }
            },
            Effect.provide(services),
            locationErrors,
          ),
        )
        .handle(
          "voice.makerModels",
          Effect.fn("server.voice.makerModels")(
            function* (request) {
              const voice = yield* VoiceMakers.Service
              return { data: yield* voice.models(request.params.makerID).pipe(Effect.mapError(told)) }
            },
            Effect.provide(services),
            locationErrors,
          ),
        )
        .handle(
          "voice.makerVoices",
          Effect.fn("server.voice.makerVoices")(
            function* (request) {
              const voice = yield* VoiceMakers.Service
              const voices = yield* voice
                .voices(request.params.makerID, request.query.model)
                .pipe(Effect.mapError(told))
              return { data: { voices } }
            },
            Effect.provide(services),
            locationErrors,
          ),
        )
        .handle(
          "voice.speech",
          Effect.fn("server.voice.speech")(
            function* (request) {
              const voice = yield* VoiceMakers.Service
              return yield* voice.speak(request.payload).pipe(Effect.mapError(told))
            },
            Effect.provide(services),
            locationErrors,
          ),
        )
        // Raw, because phones name the recording ("audio/mp4") where the generated clients send plain bytes.
        .handleRaw(
          "voice.transcription",
          Effect.fn("server.voice.transcription")(
            function* (request) {
              const voice = yield* VoiceMakers.Service
              const said = (request.request.headers["content-type"] ?? "").split(";")[0]!.trim().toLowerCase()
              const audio = new Uint8Array(yield* Effect.orDie(request.request.arrayBuffer))
              const mediaType = said.startsWith("audio/") ? said : undefined
              const data = yield* voice.transcribe({ ...request.query, audio, mediaType }).pipe(Effect.mapError(told))
              return HttpServerResponse.jsonUnsafe({ data })
            },
            Effect.provide(services),
            locationErrors,
          ),
        )
    )
  }),
)
