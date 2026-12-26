export * as SessionState from "./session-state.js"

import { Schema } from "effect"
import { optional } from "./schema.js"

/** What a chat or an agent is doing, or why it is quiet. No state at all means it is not known. */
export const Name = Schema.Literals(["done", "needs-you", "sleeps", "works", "broke-off"])
export type Name = typeof Name.Type

export const Reason = Schema.Literals([
  "question",
  "permission",
  "sign-in",
  "timer",
  "limit",
  "agent",
  "credit",
  "error",
  "stopped",
  "cut-off",
])
export type Reason = typeof Reason.Type

export interface State extends Schema.Schema.Type<typeof State> {}
export const State = Schema.Struct({
  name: Name,
  reason: Reason.pipe(optional),
  /** When a sleep ends or a limit is over, in epoch milliseconds, where the engine knows it. */
  until: Schema.Finite.pipe(optional),
}).annotate({ identifier: "Session.State" })

interface Failure {
  readonly type: string
  readonly message: string
  readonly retryAfterMs?: number
}

export interface Facts {
  readonly now: number
  /** A question or a yes-or-no that is open right now. */
  readonly ask?: "question" | "permission"
  readonly running: boolean
  /** Its card on For You still waits for an answer. */
  readonly card?: boolean
  /** The kinds of the background jobs still running for it. */
  readonly jobs?: readonly string[]
  /** A wait before the model is asked again. */
  readonly retry?: { readonly type: string; readonly at: number }
  /** How its last turn ended. */
  readonly outcome?: "succeeded" | "failed" | "interrupted"
  readonly error?: Failure
  readonly failedAt?: number
  /** When an automation next wakes this chat. */
  readonly nextRun?: number
  /** The newest turn has no end of its own: whatever the chat last ended with says nothing about it. */
  readonly unfinished?: boolean
  /** How the newest turn's own record says it ended. */
  readonly ended?: "succeeded" | "failed" | "interrupted"
  /** The last words of the answer, if the person has not spoken since. */
  readonly last?: string
}

const RATE_LIMIT = "provider.rate-limit"
/** The error of a turn that ended because the engine did, and that goes on only when its person says so. */
export const CUT_OFF = "session.cut-off"

function broke(facts: Facts): State {
  const error = facts.error
  if (error?.type === "provider.auth") return { name: "needs-you", reason: "sign-in" }
  if (error?.message.includes("Your RHOBEAR balance has run out")) return { name: "broke-off", reason: "credit" }
  if (error?.type === CUT_OFF) return { name: "broke-off", reason: "cut-off" }
  if (error?.type !== RATE_LIMIT) return { name: "broke-off", reason: "error" }
  const until = error.retryAfterMs !== undefined && facts.failedAt !== undefined ? facts.failedAt + error.retryAfterMs : undefined
  return { name: "broke-off", reason: "limit", ...(until === undefined ? {} : { until }) }
}

export function of(facts: Facts): State | undefined {
  if (facts.ask) return { name: "needs-you", reason: facts.ask }
  if (facts.running) {
    if (facts.retry?.type === RATE_LIMIT && facts.retry.at > facts.now)
      return { name: "sleeps", reason: "limit", until: facts.retry.at }
    return { name: "works" }
  }
  // A helper's work is waited for; anything else still running is the chat's own work.
  if (facts.jobs?.length)
    return facts.jobs.every((kind) => kind === "subagent") ? { name: "sleeps", reason: "agent" } : { name: "works" }
  // Closing the app writes "interrupted" on the turn but leaves the chat's outcome: nobody stopped it.
  if (facts.unfinished || (facts.ended === "interrupted" && facts.outcome !== "interrupted")) return
  if (facts.outcome === "failed") return broke(facts)
  if (facts.outcome === "interrupted") return { name: "broke-off", reason: "stopped" }
  if (facts.card) return { name: "needs-you", reason: "question" }
  if (facts.nextRun !== undefined && facts.nextRun > facts.now)
    return { name: "sleeps", reason: "timer", until: facts.nextRun }
  if (facts.last?.trimEnd().endsWith("?")) return { name: "needs-you", reason: "question" }
  return facts.outcome === "succeeded" ? { name: "done" } : undefined
}

interface Said {
  readonly type: string
  readonly content?: ReadonlyArray<{
    readonly type: string
    readonly text?: string
    readonly state?: { readonly status: string }
  }>
  readonly outcome?: "succeeded" | "failed" | "interrupted"
  readonly retry?: { readonly at: number; readonly error: { readonly type: string } }
  readonly error?: Failure
  readonly time?: { readonly created: number }
}

/** What the newest messages of a chat (oldest first) add to the facts. */
export function fromMessages(
  messages: readonly Said[],
): Pick<Facts, "last" | "retry" | "error" | "failedAt" | "unfinished" | "ended"> {
  const spoke = messages.findLastIndex((message) => message.type === "user")
  const answered = messages.findLastIndex((message) => message.type === "assistant")
  const answer = messages[answered]
  const last = answered > spoke ? answer?.content?.findLast((part) => part.type === "text")?.text : undefined
  const ended = messages.findLastIndex((message) => message.type === "idle")
  const end = messages[ended]
  const out = answer?.content?.some(
    (part) => part.type === "tool" && (part.state?.status === "running" || part.state?.status === "streaming"),
  )
  return {
    ...(end?.outcome ? { ended: end.outcome } : {}),
    ...((answered > ended && out) || (ended >= 0 && spoke > ended) ? { unfinished: true } : {}),
    ...(last === undefined ? {} : { last }),
    ...(answered > spoke && answer?.retry ? { retry: { type: answer.retry.error.type, at: answer.retry.at } } : {}),
    ...(end?.error ? { error: end.error, failedAt: end.time?.created } : {}),
  }
}
