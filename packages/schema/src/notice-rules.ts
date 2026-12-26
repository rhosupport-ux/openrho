export * as NoticeRules from "./notice-rules.js"

import { Schema } from "effect"
import { ephemeral, inventory } from "./event.js"
import { optional } from "./schema.js"

/** How an agent may reach the person: it may ring, only leave notes, or neither. */
export const Ring = Schema.Literals(["call", "notes", "off"]).annotate({ identifier: "NoticeRules.Ring" })
export type Ring = typeof Ring.Type

/** What an agent itself sends. What the app tells about a chat (done, needs a yes, stopped) stands in its own settings. */
export const Kind = Schema.Literals(["call", "note"]).annotate({ identifier: "NoticeRules.Kind" })
export type Kind = typeof Kind.Type

export const KindRule = Schema.Struct({
  on: Schema.Boolean,
  /** The name of the sound; without one the app's own, and "none" is silence. */
  sound: Schema.String.pipe(optional),
}).annotate({ identifier: "NoticeRules.KindRule" })
export interface KindRule extends Schema.Schema.Type<typeof KindRule> {}

/** A minute of the day on the person's own clock: 0 is midnight, 1439 the last one. */
export const Minute = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 1439 })).annotate({
  identifier: "NoticeRules.Minute",
})

/** From `from` until `to`, over midnight when `to` is the earlier one. The same minute twice is the whole day. */
export const Quiet = Schema.Struct({
  on: Schema.Boolean,
  from: Minute,
  to: Minute,
}).annotate({ identifier: "NoticeRules.Quiet" })
export interface Quiet extends Schema.Schema.Type<typeof Quiet> {}

export const Rules = Schema.Struct({
  /** Only agents the person has answered for. Any other has not been asked about yet, and may not ring. */
  agents: Schema.Array(Schema.Struct({ agent: Schema.String, ring: Ring })),
  kinds: Schema.Struct({ call: KindRule, note: KindRule }),
  quiet: Quiet,
}).annotate({ identifier: "NoticeRules.Rules" })
export interface Rules extends Schema.Schema.Type<typeof Rules> {}

const Updated = ephemeral({ type: "notice-rules.updated", schema: {} })
export const Event = { Updated, Definitions: inventory(Updated) }

/** Whether the quiet hours hold at this minute of the day. */
export const quietAt = (quiet: Quiet, minute: number) => {
  if (!quiet.on) return false
  if (quiet.from < quiet.to) return minute >= quiet.from && minute < quiet.to

  return minute >= quiet.from || minute < quiet.to
}
