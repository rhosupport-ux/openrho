export * as NextAsks from "./next-asks.js"

import { Schema } from "effect"

/** The two sides of the app, as the empty page asks for them. */
export const Side = Schema.Literals(["chat", "code"]).annotate({ identifier: "NextAsks.Side" })
export type Side = typeof Side.Type

/** One thing the person might ask next: the words on the button and the message a press puts in the box. */
export const Ask = Schema.Struct({
  label: Schema.String,
  prompt: Schema.String,
}).annotate({ identifier: "NextAsks.Ask" })
export type Ask = typeof Ask.Type

/** What is kept for a chat between views: a mark of its last message, and the asks made from it. */
export const Stored = Schema.Struct({
  changed: Schema.String,
  side: Side,
  asks: Schema.Array(Ask),
}).annotate({ identifier: "NextAsks.Stored" })
export type Stored = typeof Stored.Type

/** The shape the model answers in. */
export const Answer = Schema.Struct({ asks: Schema.Array(Ask) }).annotate({ identifier: "NextAsks.Answer" })
export type Answer = typeof Answer.Type

/** How many asks a page shows, and how long each part may be. */
export const MAX_ASKS = 3
export const MAX_LABEL = 60
export const MAX_PROMPT = 400
