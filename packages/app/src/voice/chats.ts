/** What a live talk says about the other chats of this window. Pure: the caller brings the quiet moment. */

export type ChatNewsKind = "done" | "waiting"

export type ChatNews = {
  readonly kind: ChatNewsKind
  readonly sessionID: string
  /** Plain words, at most TITLE letters. */
  readonly title: string
}

export type ChatsState = {
  /** What waits for a quiet moment, oldest first. */
  readonly pending: readonly ChatNews[]
  /** The runs taken in already, so one run is not said twice. */
  readonly seen: readonly string[]
}

export type ChatsEvent =
  /** A chat finished its work, or waits for the person. `id` names the run. */
  | {
      readonly type: "news"
      readonly id: string
      readonly kind: ChatNewsKind
      readonly sessionID: string
      readonly title: string
    }
  /** A chat no longer waits for the person: its waiting line, if any, is dropped. */
  | { readonly type: "withdraw"; readonly sessionID: string }
  /** A moment with nobody speaking: what waits may be said. */
  | { readonly type: "quiet" }
  | { readonly type: "closed" }

/** One chat by name, or several at once as one line. */
export type ChatLine =
  | { readonly type: "one"; readonly kind: ChatNewsKind; readonly title: string }
  | { readonly type: "many"; readonly kind: ChatNewsKind; readonly count: number }

export type ChatsEffect = { readonly type: "say"; readonly line: ChatLine }

export type ChatsTransition = { readonly state: ChatsState; readonly effects: readonly ChatsEffect[] }

/** A title is read as plain words, at most about this many letters. */
export const TITLE = 60

/** Runs remembered so a repeated event is not news again. */
const SEEN = 40

export const INITIAL_CHATS_STATE: ChatsState = Object.freeze({ pending: [], seen: [] })

export function transitionChats(state: ChatsState, event: ChatsEvent): ChatsTransition {
  if (event.type === "closed")
    return state.pending.length === 0 ? unchanged(state) : { state: { pending: [], seen: state.seen }, effects: [] }

  if (event.type === "withdraw") {
    const pending = state.pending.filter((item) => item.kind !== "waiting" || item.sessionID !== event.sessionID)

    return pending.length === state.pending.length
      ? unchanged(state)
      : { state: { pending, seen: state.seen }, effects: [] }
  }

  if (event.type === "news") {
    if (state.seen.includes(event.id)) return unchanged(state)
    const news = { kind: event.kind, sessionID: event.sessionID, title: spokenTitle(event.title) }

    // A chat that finished is no longer waiting for the person: its waiting line goes with it.
    const pending =
      event.kind === "done"
        ? state.pending.filter((item) => item.kind !== "waiting" || item.sessionID !== event.sessionID)
        : state.pending

    // One run of one chat is one line, even when its event arrives twice before the quiet moment.
    const waiting = pending.some((item) => item.sessionID === news.sessionID && item.kind === news.kind)

    return {
      state: {
        pending: waiting ? pending : [...pending, news],
        seen: [...state.seen, event.id].slice(-SEEN),
      },
      effects: [],
    }
  }

  const first = state.pending[0]

  if (!first) return unchanged(state)

  // Several at once are one line, so the talk is not a list.
  const same = state.pending.filter((item) => item.kind === first.kind)

  if (same.length > 1)
    return {
      state: { pending: state.pending.filter((item) => item.kind !== first.kind), seen: state.seen },
      effects: [{ type: "say", line: { type: "many", kind: first.kind, count: same.length } }],
    }

  if (!first.title)
    return {
      state: { pending: state.pending.slice(1), seen: state.seen },
      effects: [{ type: "say", line: { type: "many", kind: first.kind, count: 1 } }],
    }

  return {
    state: { pending: state.pending.slice(1), seen: state.seen },
    effects: [{ type: "say", line: { type: "one", kind: first.kind, title: first.title } }],
  }
}

/** A chat's title as plain words for speech: no code, no marks, at most TITLE letters. */
export function spokenTitle(title: string) {
  const plain = title
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_~|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()

  if (plain.length <= TITLE) return plain

  const cut = plain.slice(0, TITLE)
  const space = cut.lastIndexOf(" ")

  return (space > TITLE / 2 ? cut.slice(0, space) : cut).trimEnd()
}

function unchanged(state: ChatsState): ChatsTransition {
  return { state, effects: [] }
}
