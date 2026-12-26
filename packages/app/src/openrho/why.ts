import { SessionState } from "@openrho/schema/session-state"

/** Line 112: what a chat is doing, or why it is quiet. Two are read from its pull request; a new chat never ran. */
export type Why = {
  readonly state: SessionState.Name | "pr-open" | "merged" | "new" | "unknown"
  readonly reason?: SessionState.Reason
  readonly until?: number
}

interface Input {
  readonly now: number
  /** The machine is off or the connection to it is lost. */
  readonly offline: boolean
  /** The list's live status. */
  readonly status: "approval" | "input" | "working" | "failed" | "done" | "ready"
  readonly messages: Parameters<typeof SessionState.fromMessages>[0]
  readonly jobs: readonly string[]
  /** Its card on For You waits for an answer. */
  readonly card?: boolean
  readonly outcome?: "succeeded" | "failed" | "interrupted"
  readonly nextRun?: number
  /** Where the chat's own pull request stands. */
  readonly pull?: string
  /** What the engine said when it listed the chat. */
  readonly listed?: SessionState.State
}

const OPEN = ["conflict", "draft", "open", "running", "failed", "changes", "ready"]

export function chatWhy(input: Input): Why {
  if (input.offline) return { state: "unknown" }
  const known = SessionState.of({
    now: input.now,
    ask: input.status === "approval" ? "permission" : input.status === "input" ? "question" : undefined,
    running: input.status === "working",
    jobs: input.jobs,
    card: input.card,
    outcome: input.outcome,
    nextRun: input.nextRun,
    ...SessionState.fromMessages(input.messages),
  })
  const listed: Why | undefined = input.listed && {
    state: input.listed.name,
    reason: input.listed.reason,
    until: input.listed.until,
  }
  // A chat whose messages are not loaded and that does nothing now: the engine's list read them, this did not.
  const unread =
    input.messages.length === 0 &&
    input.status !== "approval" &&
    input.status !== "input" &&
    input.status !== "working" &&
    input.jobs.length === 0 &&
    !input.card &&
    listed?.state !== "works"
  const read: Why | undefined = known && {
    state: known.name,
    ...(known.reason ? { reason: known.reason } : {}),
    ...(known.until ? { until: known.until } : {}),
  }
  const why: Why = (unread ? listed : undefined) ?? read ?? listed ?? { state: "unknown" }
  if (why.state !== "done" && why.state !== "unknown") return why
  if (input.pull === "merged" || input.pull === "live") return { state: "merged" }
  if (input.pull && OPEN.includes(input.pull)) return { state: "pr-open" }
  return why
}

/** A chat that never ran has nothing to say yet: "Not known" is for one that did, or that cannot be reached. */
export const unused = (why: Why, session: { outcome?: string; time: { busy?: number; idle?: number } }) =>
  why.state === "unknown" && !session.outcome && session.time.busy === undefined && session.time.idle === undefined

/** The reasons that say more than the state alone; any other pair shows the state's own words. */
const REASONS = new Set([
  "needs-you.sign-in",
  "sleeps.timer",
  "sleeps.limit",
  "sleeps.agent",
  "broke-off.error",
  "broke-off.credit",
  "broke-off.limit",
  "broke-off.stopped",
  "broke-off.cut-off",
])

const named = (why: Why) => {
  const pair = `${why.state}.${why.reason}`
  return REASONS.has(pair) ? pair : why.state
}

/** One or two words; a sleep names what it waits for, and until when where that is known. */
export function whyWords(
  why: Why,
  t: (key: string, values?: Record<string, string>) => string,
  clock: (at: number) => string,
) {
  const key = `openrho.why.${named(why)}`
  if (why.state !== "sleeps" || why.until === undefined) return t(key)
  return t(`${key}.until`, { when: clock(why.until) })
}

/** What a row of the list has room for, beside the chat's name; the whole reason is on hover. */
export function whyShort(...[why, t, clock]: Parameters<typeof whyWords>) {
  if (why.state === "sleeps" && why.until !== undefined) return t("openrho.why.until", { when: clock(why.until) })
  const name = named(why)
  return name.includes(".") || name === "pr-open" ? t(`openrho.why.short.${name}`) : whyWords(why, t, clock)
}
