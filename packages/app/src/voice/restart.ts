import { Model } from "@openrho/schema/model"
import { leastThinking, pickCallBrain, type BrainChoice, type BrainModel } from "./brain"
import type { VoiceTransportChoice } from "./call-machine"

/** The line of a call with Rho: the model that answers it, at its least thinking. */
export function houseLine<M extends BrainModel & { readonly variants?: object }>(
  models: readonly M[],
  options: { readonly chosen?: BrainChoice; readonly local?: (providerID: string) => boolean },
) {
  const brain = pickCallBrain(models, options)

  if (!brain) return
  const variant = leastThinking(Object.keys(brain.model.variants ?? {}))

  return {
    type: "house" as const,
    model: Model.Ref.parse(`${brain.model.provider.id}/${brain.model.id}${variant ? `#${variant}` : ""}`),
    tools: brain.tools,
  }
}

/** What a call read once, when it started: ears, mouth and turn-taking are read as it goes. */
export type CallStart = {
  /** The voice model that was chosen. */
  readonly whole: string | undefined
  /** The voice model the call runs with: none beside a chat that worked, and none in a call with Rho. */
  readonly voice: string | undefined
  /** A call with Rho: the model that answers it. A chat's talk is answered by the chat's own. */
  readonly brain: string | undefined
}

const named = (line: VoiceTransportChoice | undefined) =>
  line?.type === "house" && line.model ? `${line.model.providerID}/${line.model.id}` : undefined

export const startedWith = (line: VoiceTransportChoice | undefined, whole: string | undefined): CallStart => ({
  whole,
  voice: line?.type === "realtime" ? line.model : undefined,
  brain: named(line),
})

/** The line a restart takes, or nothing while it would not use anything saved since this call started. */
export function nextLine(input: {
  started: CallStart | undefined
  /** A call with Rho as it would be placed now. */
  house: VoiceTransportChoice | undefined
  whole: string | undefined
  /** The chat of the call works: beside it the chat's own model answers. */
  working: boolean
}): VoiceTransportChoice | undefined {
  if (!input.started) return

  // The phone button places a call with Rho whatever voice model is chosen, so only its answering model counts.
  if (input.started.brain !== undefined)
    return input.house && named(input.house) !== input.started.brain ? input.house : undefined

  // Nothing saved; or a voice model that a new call could not use while the chat works.
  if (input.whole === input.started.whole || (input.whole && input.working)) return

  if (input.whole === input.started.voice) return

  return input.whole ? { type: "realtime", model: input.whole } : { type: "session" }
}
