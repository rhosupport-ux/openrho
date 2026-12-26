import type { SessionMetadata } from "@openrho/client/promise"

/** What the For You page is doing with the card it shows. */
export type PagePhase = "reading" | "sending" | "failed" | "clearing"

export type Saved = SessionMetadata

export type PageState = {
  readonly phase: PagePhase
  /** The card the phase is about: a result that names another card is not this one's. */
  readonly key?: string
  readonly words: string
  readonly reason?: string
  /** Which write failed, so the card can say what did not happen. */
  readonly failure?: "send" | "clear"
  /** Cards the chat took, or the person put away with Done. */
  readonly taken: readonly string[]
  /** Cards the person put off, in the order they did. */
  readonly later: readonly string[]
  /** What each taken card's chat held before Done, so it can be put back. */
  readonly saved: Readonly<Record<string, Saved>>
  readonly restoring: readonly string[]
}

export const START: PageState = { phase: "reading", words: "", taken: [], later: [], saved: {}, restoring: [] }

export type PageEvent =
  | { readonly type: "answer"; readonly key: string; readonly words: string }
  | { readonly type: "answered"; readonly key: string }
  | { readonly type: "send.failed"; readonly key: string; readonly reason: string }
  | { readonly type: "done"; readonly key: string }
  | { readonly type: "cleared"; readonly key: string; readonly metadata: Saved }
  | { readonly type: "clear.failed"; readonly key: string; readonly reason: string }
  | { readonly type: "later"; readonly key: string }
  | { readonly type: "undo"; readonly key: string }
  | { readonly type: "restored"; readonly key: string }
  | { readonly type: "restore.failed"; readonly key: string }

export type PageEffect =
  | { readonly type: "send"; readonly key: string; readonly words: string }
  | { readonly type: "clear"; readonly key: string }
  | { readonly type: "restore"; readonly key: string; readonly metadata: Saved }

export type PageStep = { readonly state: PageState; readonly effects: readonly PageEffect[] }

const still = (state: PageState): PageStep => ({ state, effects: [] })

const add = (list: readonly string[], key: string) => (list.includes(key) ? list : [...list, key])

const drop = (list: readonly string[], key: string) => (list.includes(key) ? list.filter((item) => item !== key) : list)

const without = (record: Readonly<Record<string, Saved>>, key: string) => {
  if (!(key in record)) return record
  const { [key]: _, ...rest } = record

  return rest
}

/**
 * The page's one lifecycle. An answer leaves at once and cannot be taken back; Done takes the card away and keeps what
 * the chat held so it can be put back; Later moves it to the end of this window's queue and can be undone. A press in a
 * phase that already has the work in hand does nothing, so a double press sends one message.
 */
export function transition(state: PageState, event: PageEvent): PageStep {
  switch (event.type) {
    case "answer": {
      if (state.phase === "sending" || state.phase === "clearing") return still(state)
      const words = event.words.trim()

      if (!words) return still(state)

      return {
        state: { ...state, phase: "sending", key: event.key, words, reason: undefined, failure: undefined },
        effects: [{ type: "send", key: event.key, words }],
      }
    }

    case "answered":
      if (state.phase !== "sending" || state.key !== event.key) return still(state)

      return {
        state: {
          ...state,
          phase: "reading",
          key: undefined,
          words: "",
          reason: undefined,
          failure: undefined,
          taken: add(state.taken, event.key),
          later: drop(state.later, event.key),
        },
        effects: [],
      }

    case "send.failed":
      return state.phase === "sending" && state.key === event.key
        ? { state: { ...state, phase: "failed", reason: event.reason, failure: "send" }, effects: [] }
        : still(state)

    case "done":
      return state.phase === "sending" || state.phase === "clearing"
        ? still(state)
        : {
            state: { ...state, phase: "clearing", key: event.key, reason: undefined, failure: undefined },
            effects: [{ type: "clear", key: event.key }],
          }

    case "cleared":
      if (state.phase !== "clearing" || state.key !== event.key) return still(state)

      return {
        state: {
          ...state,
          phase: "reading",
          key: undefined,
          reason: undefined,
          failure: undefined,
          taken: add(state.taken, event.key),
          later: drop(state.later, event.key),
          saved: { ...state.saved, [event.key]: event.metadata },
        },
        effects: [],
      }

    case "clear.failed":
      return state.phase === "clearing" && state.key === event.key
        ? { state: { ...state, phase: "failed", reason: event.reason, failure: "clear" }, effects: [] }
        : still(state)

    case "later":
      return state.phase === "sending" || state.phase === "clearing"
        ? still(state)
        : {
            state: {
              ...state,
              phase: "reading",
              key: undefined,
              reason: undefined,
              failure: undefined,
              later: [...state.later.filter((item) => item !== event.key), event.key],
            },
            effects: [],
          }

    case "undo": {
      if (state.restoring.includes(event.key)) return still(state)
      const metadata = state.saved[event.key]

      if (metadata)
        return {
          state: { ...state, restoring: add(state.restoring, event.key) },
          effects: [{ type: "restore", key: event.key, metadata }],
        }

      if (!state.later.includes(event.key)) return still(state)

      return { state: { ...state, later: drop(state.later, event.key) }, effects: [] }
    }

    case "restored":
      if (!state.restoring.includes(event.key)) return still(state)

      return {
        state: {
          ...state,
          taken: drop(state.taken, event.key),
          restoring: drop(state.restoring, event.key),
          saved: without(state.saved, event.key),
        },
        effects: [],
      }

    case "restore.failed":
      if (!state.restoring.includes(event.key)) return still(state)

      return { state: { ...state, restoring: drop(state.restoring, event.key) }, effects: [] }
  }
}
