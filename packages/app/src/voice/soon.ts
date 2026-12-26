/** What a live talk says while it waits for an answer, and when. Pure: the caller brings the time. */

/** A short word a talk may say while the model thinks. */
export type SoonWord = "mmhm" | "second" | "see" | "still"

/** In this order, so the same filler is not said twice in a row. */
const FILLERS = ["mmhm", "second", "see"] as const satisfies readonly SoonWord[]

/** No answer this soon after the question: one short word, so no silence falls. */
export const FIRST_MS = 1_200

/** Still nothing this long after the question: "Still on it." Then quiet; the panel says that it works. */
export const STILL_MS = 8_000

/** Quiet after the person speaks before a word is said, so nothing is said over them. */
export const QUIET_MS = 1_200

/** At most this many words for one question. */
export const MOST = 2

export type SoonState =
  | {
      readonly status: "quiet"
      /** The last word said, so the next filler is a different one. */
      readonly last?: SoonWord
    }
  | {
      readonly status: "waiting"
      readonly askedAt: number
      /** How many words this question has had: at most MOST. */
      readonly said: number
      readonly last?: SoonWord
      /** When the next word is due; none once they were all said. */
      readonly dueAt?: number
    }

export type SoonEvent =
  /** The person's question went out to the chat. */
  | { readonly type: "asked"; readonly now: number }
  /** The answer's first sentence is there. */
  | { readonly type: "answered" }
  /** The answer is heard. */
  | { readonly type: "sounding" }
  /** The person is speaking. */
  | { readonly type: "person.spoke"; readonly now: number }
  /** The talk ended, or the chat waits for the person's yes: nothing more is said about this question. */
  | { readonly type: "closed" }
  | { readonly type: "time"; readonly now: number }

export type SoonEffect = { readonly type: "say"; readonly word: SoonWord }

export type SoonTransition = { readonly state: SoonState; readonly effects: readonly SoonEffect[] }

export const INITIAL_SOON_STATE: SoonState = Object.freeze({ status: "quiet" })

export function transitionSoon(state: SoonState, event: SoonEvent): SoonTransition {
  if (event.type === "asked")
    return {
      state: { status: "waiting", askedAt: event.now, said: 0, last: state.last, dueAt: event.now + FIRST_MS },
      effects: [],
    }

  if (event.type === "answered" || event.type === "sounding")
    return state.status === "quiet" ? unchanged(state) : { state: { status: "quiet", last: state.last }, effects: [] }

  if (event.type === "closed")
    return state.status === "quiet" ? unchanged(state) : { state: { status: "quiet", last: state.last }, effects: [] }

  if (event.type === "person.spoke") {
    if (state.status !== "waiting" || state.dueAt === undefined) return unchanged(state)
    const dueAt = Math.max(state.dueAt, event.now + QUIET_MS)

    return dueAt === state.dueAt ? unchanged(state) : { state: { ...state, dueAt }, effects: [] }
  }

  if (state.status !== "waiting" || state.dueAt === undefined || event.now < state.dueAt) return unchanged(state)

  // A first tick this late would say one word and then the other at once: only the second one is said.
  if (state.said === 0 && event.now >= state.askedAt + STILL_MS)
    return {
      state: { status: "waiting", askedAt: state.askedAt, said: MOST, last: "still" },
      effects: [{ type: "say", word: "still" }],
    }

  if (state.said === 0) {
    const word = next(state.last)

    return {
      state: { status: "waiting", askedAt: state.askedAt, said: 1, last: word, dueAt: state.askedAt + STILL_MS },
      effects: [{ type: "say", word }],
    }
  }

  return {
    state: { status: "waiting", askedAt: state.askedAt, said: MOST, last: "still" },
    effects: [{ type: "say", word: "still" }],
  }
}

/** The filler after this one; none was said yet, so the first one. */
function next(last: SoonWord | undefined): SoonWord {
  const at = last ? FILLERS.findIndex((word) => word === last) : -1

  return FILLERS[(at + 1) % FILLERS.length]!
}

function unchanged(state: SoonState): SoonTransition {
  return { state, effects: [] }
}
