export * as ForYou from "./for-you.js"

import { Option, Schema } from "effect"
import { optional } from "./schema.js"
import { SessionID } from "./session-id.js"

/** The key of the card in its Session's metadata. A Session holds at most one: a new card replaces the last. */
export const metadataKey = "forYou"

export interface Choice extends Schema.Schema.Type<typeof Choice> {}
export const Choice = Schema.Struct({
  label: Schema.String,
  detail: optional(Schema.String),
}).annotate({ identifier: "ForYou.Choice" })

export interface File extends Schema.Schema.Type<typeof File> {}
export const File = Schema.Struct({
  path: Schema.String,
  /** An `image/`, `video/` or `audio/` type, read from the file itself. */
  mime: Schema.String,
}).annotate({ identifier: "ForYou.File" })

/**
 * Something a Session's agent chose to show its person: the cards of the For You row on the phones and the desktop.
 * It is text to read, never an action to run: an answer, a choice's label or the person's own words, is an ordinary
 * message to the Session, and that message takes the card down.
 */
export interface Card extends Schema.Schema.Type<typeof Card> {}
export const Card = Schema.Struct({
  id: Schema.String,
  /** Children and forks inherit metadata: a card counts only on the Session named here. */
  sessionID: SessionID,
  time: Schema.Finite,
  title: Schema.String,
  text: optional(Schema.String),
  /** Whether the agent waits for an answer. A card that asks has no Done: answering takes it down. */
  asks: Schema.Boolean,
  /** The first is the agent's own pick. Only on a card that asks. */
  choices: optional(Schema.Array(Choice)),
  files: optional(Schema.Array(File)),
  page: optional(Schema.String),
}).annotate({ identifier: "ForYou.Card" })

const decode = Schema.decodeUnknownOption(Card)

/** Whether this chat's own card still waits for its person. */
export const waits = (metadata: { readonly [key: string]: unknown } | undefined, sessionID: string) =>
  Option.exists(decode(metadata?.[metadataKey]), (card) => card.asks && card.sessionID === sessionID)
