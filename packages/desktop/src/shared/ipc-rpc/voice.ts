import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Transferable } from "effect/workers"
import { Agent } from "@openrho/schema/agent"

// The state is `VoiceState` (shared/voice.ts). A refusal comes back as `error`, in words for the person.
const Reply = Schema.Struct({ state: Schema.optional(Schema.Unknown), error: Schema.optional(Schema.String) })

export const VoiceState = Rpc.make("VoiceState", { success: Reply })

export const VoiceChoose = Rpc.make("VoiceChoose", { payload: { change: Schema.Unknown }, success: Reply })

export const VoiceSaveKey = Rpc.make("VoiceSaveKey", {
  payload: { id: Schema.String, value: Schema.String },
  success: Reply,
})

export const VoiceSpeakStart = Rpc.make("VoiceSpeakStart", {
  payload: { text: Schema.String, voice: Schema.optional(Agent.Voice) },
  success: Schema.Number,
})

// One piece of audio (16-bit mono), or `done`.
export const VoiceSpeakNext = Rpc.make("VoiceSpeakNext", {
  payload: { id: Schema.Number },
  success: Schema.Struct({
    done: Schema.Boolean,
    error: Schema.optional(Schema.String),
    sampleRate: Schema.optional(Schema.Number),
    samples: Schema.optional(Transferable.Uint8Array),
  }),
})

export const VoiceStop = Rpc.make("VoiceStop")

// Dictation. Its state and events are `DictationState` and `DictationEvent` (@openrho/app/dictation-platform).
const Session = { id: Schema.Number }

export const DictationState = Rpc.make("DictationState", { success: Schema.Unknown })

export const DictationChoose = Rpc.make("DictationChoose", {
  payload: { source: Schema.Literals(["local", "rhobear"]) },
  success: Schema.Unknown,
})

// Answers once the model is here, or the download was cancelled or failed.
export const DictationDownload = Rpc.make("DictationDownload")

export const DictationCancelDownload = Rpc.make("DictationCancelDownload")

export const DictationStart = Rpc.make("DictationStart", {
  payload: {
    settings: Schema.optional(
      Schema.Struct({ threshold: Schema.Number, pauseMs: Schema.Number, interruptMs: Schema.Number }),
    ),
  },
  success: Schema.Number,
})

export const DictationHear = Rpc.make("DictationHear", {
  payload: { id: Schema.Number, samples: Transferable.Uint8Array },
})

export const DictationFinish = Rpc.make("DictationFinish", { payload: Session })

export const DictationCancel = Rpc.make("DictationCancel", { payload: Session })

// The next event, or none once the dictation is over.
export const DictationNext = Rpc.make("DictationNext", {
  payload: Session,
  success: Schema.Struct({ event: Schema.optional(Schema.Unknown) }),
})

// "Hey Rho". Its state and replies are `EarState` and `EarReply` (@openrho/app/ear-platform).
export const EarState = Rpc.make("EarState", { success: Schema.Unknown })

export const EarSetEnabled = Rpc.make("EarSetEnabled", {
  payload: { enabled: Schema.Boolean },
  success: Schema.Unknown,
})

export const EarSetTalking = Rpc.make("EarSetTalking", { payload: { active: Schema.Boolean } })

export const EarSetReading = Rpc.make("EarSetReading", { payload: { active: Schema.Boolean } })

export const EarHear = Rpc.make("EarHear", { payload: { samples: Transferable.Uint8Array } })

export const EarFail = Rpc.make("EarFail", { payload: { reason: Schema.String }, success: Schema.Unknown })

export const VoiceRpcs = RpcGroup.make(
  VoiceState,
  VoiceChoose,
  VoiceSaveKey,
  VoiceSpeakStart,
  VoiceSpeakNext,
  VoiceStop,
  DictationState,
  DictationChoose,
  DictationDownload,
  DictationCancelDownload,
  DictationStart,
  DictationHear,
  DictationFinish,
  DictationCancel,
  DictationNext,
  EarState,
  EarSetEnabled,
  EarSetTalking,
  EarSetReading,
  EarHear,
  EarFail,
)
