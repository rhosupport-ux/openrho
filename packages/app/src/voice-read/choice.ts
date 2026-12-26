import { Schema } from "effect"
import type { Agent } from "@openrho/schema/agent"

/** Person-owned choices first; neither an agent nor its file can replace them. */
export function preferredVoice(input: {
  chat?: Agent.Voice
  appAgent?: Agent.Voice
  fileAgent?: Agent.Voice
  skill?: Agent.Voice
}) {
  return input.chat ?? input.appAgent ?? input.fileAgent ?? input.skill
}

export function voiceID(voice: Agent.Voice) {
  return Schema.is(Schema.String)(voice) ? voice : voice.name
}
