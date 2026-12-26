export * as SessionBeside from "./beside.js"

import { Option, Schema } from "effect"
import type { Session } from "../session.js"
import { SessionSchema } from "./schema.js"

/** What a side chat keeps about the chat it stands beside. The app writes it when it makes one for a live talk. */
export const besideKey = "openrho/beside"

const Beside = Schema.Struct({ sessionID: SessionSchema.ID, title: Schema.String })
const decodeBeside = Schema.decodeUnknownOption(Beside)

/** The chat this one stands beside, when it is a side chat. */
export const beside = (metadata: Session.Info["metadata"]) => Option.getOrUndefined(decodeBeside(metadata?.[besideKey]))

const decodeSpoken = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Struct({ instruction: Schema.String })))

/** What the person said, without what the app writes around it. */
export const spoken = (text: string) => {
  if (!text.startsWith("Voice delegation")) return text
  const body = text.slice(text.indexOf("\n") + 1)

  return Option.match(decodeSpoken(body), { onNone: () => text, onSome: (said) => said.instruction })
}
