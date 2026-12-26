export * as ConfigCompaction from "./compaction.js"

import { Schema } from "effect"
import { NonNegativeInt, optional, PositiveInt } from "../schema.js"

export class Keep extends Schema.Class<Keep>("Config.Compaction.Keep")({
  tokens: NonNegativeInt.pipe(optional),
}) {}

/** A share of the model's window such as "20%" or "12.5%", from 1% up to but not including 100%. */
export const Percent = Schema.String.check(Schema.isPattern(/^([1-9]\d?(\.\d+)?)%$/u)).annotate({
  identifier: "Config.Compaction.Percent",
})
export type Percent = typeof Percent.Type

export class Info extends Schema.Class<Info>("Config.Compaction")({
  auto: Schema.Boolean.pipe(optional),
  background: Schema.Boolean.pipe(optional).annotate({
    description:
      "Write the summary in the background as the session nears automatic compaction, so it does not wait for one (default: true). A summary that is never used still costs tokens.",
  }),
  keep: Keep.pipe(optional),
  buffer: Schema.Union([Percent, NonNegativeInt]).pipe(optional).annotate({
    description:
      'Room kept free below the model\'s context window before automatic compaction, as a share of the window from "1%" to "99%", such as "20%" to compact at 80% full. A token count is also accepted.',
  }),
  at: Schema.Record(Schema.NonEmptyString, PositiveInt).pipe(optional).annotate({
    description:
      'Tokens at which the chats of one model are summed up, by "provider/model", such as { "openai/gpt-5.5": 250000 }. It comes before `buffer`. A number above what the model holds means as late as it can.',
  }),
}) {}

/** The least of the window kept free for the last reply before compaction and for the summary itself. */
export const RESERVE_MIN = 16_000
/**
 * Share of the window kept free before automatic compaction. Above `RESERVE_MIN`, the margin absorbs a large step past
 * the trigger, so the whole conversation still goes out unchanged and reuses the cache. Single steps grew by up to
 * ~22k tokens at p99 in real sessions, so more than `RESERVE_MAX` would only leave a large window unused.
 */
const RESERVE_SHARE = 0.15
const RESERVE_MAX = 40_000
/** A point set lower than this would compact again and again: instructions, tools and the summary already fill some of it. */
export const AT_MIN = 50_000

type Limit = { readonly context: number; readonly input?: number }

/**
 * The largest prompt the model takes, or 0 when unknown. Unknown limits are reported as 0, and an unknown input limit
 * falls back to the context window. The context window also holds the reply, so an input limit above it, as some
 * catalogs and config overrides report, cannot be used in full.
 */
export const inputWindow = (limit: Limit) =>
  limit.input && limit.context ? Math.min(limit.input, limit.context) : limit.input || limit.context

/** The tokens at which a model's chat is compacted by itself. The engine goes by it and the app shows it. */
export const ceiling = (
  limit: Limit,
  { buffer, at }: { readonly buffer?: number | string; readonly at?: Readonly<Record<string, number>> },
  model?: { readonly providerID: string; readonly id: string },
) => {
  const chosen = model && at?.[`${model.providerID}/${model.id}`]
  // With no window at all, only a provider rejection can limit the request.
  const window = inputWindow(limit)
  if (window <= 0) return chosen === undefined ? Number.POSITIVE_INFINITY : Math.max(chosen, AT_MIN)
  const least = window >= 2 * RESERVE_MIN ? RESERVE_MIN : 0
  if (chosen !== undefined) return Math.min(Math.max(chosen, AT_MIN), window - least)
  const tokens = typeof buffer === "string" ? Math.round((window * Number.parseFloat(buffer)) / 100) : buffer
  // A buffer that leaves no room, such as one set for a larger model, is ignored.
  if (tokens !== undefined && tokens < window) return window - tokens
  return window - Math.min(Math.max(Math.floor(window * RESERVE_SHARE), least), RESERVE_MAX)
}
