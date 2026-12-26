export type DealState =
  | { readonly type: "ready"; readonly attempt: number }
  | { readonly type: "dealing"; readonly attempt: number }
  | { readonly type: "disposed"; readonly attempt: number }

export type DealEvent =
  | { readonly type: "deal"; readonly still: boolean }
  | { readonly type: "dealt"; readonly attempt: number }
  | { readonly type: "cancel" }
  | { readonly type: "dispose" }

export const dealState = (): DealState => ({ type: "ready", attempt: 0 })

/** The visible dealing phase; stale animation endings and disposed decks do nothing. */
export function transition(state: DealState, event: DealEvent): DealState {
  if (state.type === "disposed") return state

  if (event.type === "dispose") return { type: "disposed", attempt: state.attempt }

  if (event.type === "cancel") return state.type === "ready" ? state : { type: "ready", attempt: state.attempt }

  if (event.type === "deal") {
    if (event.still) return state.type === "ready" ? state : { type: "ready", attempt: state.attempt }

    return { type: "dealing", attempt: state.attempt + 1 }
  }

  if (state.type === "dealing" && state.attempt === event.attempt) return { type: "ready", attempt: state.attempt }

  return state
}
