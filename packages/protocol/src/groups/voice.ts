import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import {
  InvalidRequestError,
  LocationNotFoundError,
  ServiceUnavailableError,
  VoiceMakerBusyError,
  VoiceMakerCreditError,
  VoiceMakerDownError,
  VoiceMakerKeyError,
  VoiceMakerRequestError,
} from "../errors.js"

export const VoiceTransportType = Schema.Literals(["webrtc", "websocket"]).annotate({
  identifier: "VoiceTransportType",
})

export const VoiceModel = Schema.Struct({
  model: Schema.String,
  name: Schema.String,
  engine: Schema.String,
  provider: Schema.String,
  transports: Schema.Array(VoiceTransportType),
  available: Schema.Boolean,
}).annotate({ identifier: "VoiceModel" })

export const VoiceWebRTCTransportInput = Schema.Struct({
  type: Schema.Literal("webrtc"),
  sdp: Schema.String,
  dcid: Schema.optional(Schema.Number),
}).annotate({ identifier: "VoiceWebRTCTransportInput" })

export const VoiceWebSocketTransportInput = Schema.Struct({
  type: Schema.Literal("websocket"),
}).annotate({ identifier: "VoiceWebSocketTransportInput" })

export const VoiceTransportInput = Schema.Union([
  VoiceWebRTCTransportInput,
  VoiceWebSocketTransportInput,
]).annotate({ identifier: "VoiceTransportInput" })

export const VoiceWebRTCTransport = Schema.Struct({
  type: Schema.Literal("webrtc"),
  sdp: Schema.String,
}).annotate({ identifier: "VoiceWebRTCTransport" })

export const VoiceWebSocketTransport = Schema.Struct({
  type: Schema.Literal("websocket"),
  url: Schema.String,
  token: Schema.String,
  expiresAt: Schema.Number,
}).annotate({ identifier: "VoiceWebSocketTransport" })

export const VoiceTransport = Schema.Union([
  VoiceWebRTCTransport,
  VoiceWebSocketTransport,
]).annotate({ identifier: "VoiceTransport" })

/** Why a voice maker did not answer. The message beside it is a finished sentence to show, without key or address. */
export const VoiceMakerCode = Schema.Literals([
  "no_key",
  "key_refused",
  "no_credit",
  "busy",
  "too_long",
  "unsupported",
  "maker_down",
]).annotate({ identifier: "VoiceMakerCode" })

export const VoiceMaker = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  ready: Schema.Boolean.annotate({ description: "The computer has a key for it that the maker did not refuse." }),
  speaks: Schema.Boolean,
  hears: Schema.Boolean,
  ownAddress: Schema.optional(Schema.Boolean),
  keyUrl: Schema.optional(Schema.String).annotate({ description: "The maker's page where a key is made." }),
  problem: Schema.optional(VoiceMakerCode),
}).annotate({ identifier: "VoiceMaker" })

export const VoicePrice = Schema.Struct({
  usd: Schema.optional(Schema.Finite),
  usdOut: Schema.optional(Schema.Finite).annotate({ description: "Only with million tokens: what comes back." }),
  credits: Schema.optional(Schema.Finite).annotate({ description: "Credits of the person's plan at the maker." }),
  per: Schema.Literals(["million characters", "hour", "million tokens", "character"]),
}).annotate({ identifier: "VoicePrice" })

export const VoiceSpeechModel = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  price: Schema.optional(VoicePrice).annotate({ description: "Missing when the maker's list gives none." }),
  voices: Schema.optional(Schema.Int),
  maxCharacters: Schema.optional(Schema.Int),
  instructions: Schema.optional(Schema.Boolean),
}).annotate({ identifier: "VoiceSpeechModel" })

export const VoiceTranscriptionModel = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  price: Schema.optional(VoicePrice),
}).annotate({ identifier: "VoiceTranscriptionModel" })

export const VoiceMakerVoice = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  about: Schema.optional(Schema.String),
  language: Schema.optional(Schema.String),
  sample: Schema.optional(Schema.String).annotate({ description: "A free recording from the maker." }),
}).annotate({ identifier: "VoiceMakerVoice" })

export const VoiceSpeechEvent = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("speech.start"),
    format: Schema.String,
    sampleRate: Schema.optional(Schema.Int),
    channels: Schema.optional(Schema.Int),
  }),
  Schema.Struct({ type: Schema.Literal("speech.audio.delta"), audio: Schema.Uint8ArrayFromBase64 }),
  Schema.Struct({ type: Schema.Literal("speech.audio.done") }),
  Schema.Struct({ type: Schema.Literal("error"), code: VoiceMakerCode, message: Schema.String }),
]).annotate({ identifier: "VoiceSpeechEvent" })

export const VoiceTranscript = Schema.Struct({
  text: Schema.String,
  language: Schema.optional(Schema.String),
  seconds: Schema.optional(Schema.Finite),
}).annotate({ identifier: "VoiceTranscript" })

const makerErrors = [
  VoiceMakerKeyError,
  VoiceMakerCreditError,
  VoiceMakerBusyError,
  VoiceMakerRequestError,
  VoiceMakerDownError,
  LocationNotFoundError,
] as const

export const VoiceGroup = HttpApiGroup.make("server.voice")
  .add(
    HttpApiEndpoint.get("voice.models", "/api/experimental/voice/models", {
      success: Schema.Struct({
        data: Schema.Struct({
          models: Schema.Array(VoiceModel),
          default: Schema.optional(Schema.String),
        }),
      }).annotate({ identifier: "VoiceModelsResponse" }),
      error: [ServiceUnavailableError, LocationNotFoundError],
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.voice.models",
        summary: "List voice models",
        description:
          "List supported voice models, their transports, and whether the server has a usable API key for each provider.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("voice.session", "/api/experimental/voice/session", {
      payload: Schema.Struct({
        model: Schema.String,
        session: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
        transport: VoiceTransportInput,
      }),
      success: Schema.Struct({
        data: Schema.Struct({
          transport: VoiceTransport,
        }),
      }).annotate({ identifier: "VoiceSessionResponse" }),
      error: [InvalidRequestError, ServiceUnavailableError, LocationNotFoundError],
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.voice.session",
        summary: "Create voice session",
        description:
          "Create a server-brokered voice session using the server's configured provider credentials and return the WebRTC SDP answer or WebSocket ephemeral token.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.get("voice.makers", "/api/experimental/voice/makers", {
      success: Schema.Struct({ data: Schema.Struct({ makers: Schema.Array(VoiceMaker) }) }).annotate({
        identifier: "VoiceMakersResponse",
      }),
      error: LocationNotFoundError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.voice.makers",
        summary: "List voice makers",
        description:
          "List the makers of voices this computer can reach with the person's own keys, ready ones first. Keys never leave the computer.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.get("voice.makerModels", "/api/experimental/voice/makers/:makerID/models", {
      params: { makerID: Schema.String },
      success: Schema.Struct({
        data: Schema.Struct({
          readAt: Schema.Finite,
          speech: Schema.Array(VoiceSpeechModel),
          transcription: Schema.Array(VoiceTranscriptionModel),
        }),
      }).annotate({ identifier: "VoiceMakerModelsResponse" }),
      error: makerErrors,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.voice.maker.models",
        summary: "List a maker's models and prices",
        description: "Read what a voice maker offers, with prices, from the maker's own list.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.get("voice.makerVoices", "/api/experimental/voice/makers/:makerID/voices", {
      params: { makerID: Schema.String },
      query: { model: Schema.optional(Schema.String) },
      success: Schema.Struct({ data: Schema.Struct({ voices: Schema.Array(VoiceMakerVoice) }) }).annotate({
        identifier: "VoiceMakerVoicesResponse",
      }),
      error: makerErrors,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.voice.maker.voices",
        summary: "List a maker's voices",
        description: "List the voices of a maker's model, with a free sample where the maker has one.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("voice.speech", "/api/experimental/voice/speech", {
      payload: Schema.Struct({
        maker: Schema.String,
        model: Schema.String,
        text: Schema.String.check(Schema.isMinLength(1)),
        voice: Schema.optional(Schema.String),
        format: Schema.optional(Schema.Literals(["mp3", "pcm"])),
        speed: Schema.optional(Schema.Finite),
        instructions: Schema.optional(Schema.String),
      }),
      success: HttpApiSchema.StreamSse({ data: VoiceSpeechEvent }),
      error: makerErrors,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.voice.speech",
        summary: "Speak a text",
        description:
          "Speak a text through the person's own key. The sound is whole only when speech.audio.done arrived; a break is an error event.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("voice.transcription", "/api/experimental/voice/transcription", {
      query: { maker: Schema.String, model: Schema.String, language: Schema.optional(Schema.String) },
      // Any audio content type is taken too; the kind of recording is read from the recording itself otherwise.
      payload: Schema.Uint8Array.pipe(HttpApiSchema.asUint8Array()),
      success: Schema.Struct({ data: VoiceTranscript }).annotate({ identifier: "VoiceTranscriptionResponse" }),
      error: makerErrors,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "experimental.voice.transcription",
        summary: "Write a recording down",
        description: "Write one recording down through the person's own key. Nothing heard is an empty text.",
      }),
    ),
  )
  .annotateMerge(
    OpenApi.annotations({
      title: "voice",
      description: "Experimental server-brokered voice session routes.",
    }),
  )
