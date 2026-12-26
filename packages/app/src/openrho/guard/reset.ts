/** How long the first press of "Remove all" stands before it means nothing again. */
export const RESET_WAIT_MS = 8_000

/** Two presses take every standing yes back: the first arms it, the second does it. */
export type ResetState = { readonly status: "idle" } | { readonly status: "armed"; readonly at: number }

export const IDLE_RESET: ResetState = { status: "idle" }

/** Whether the first press still stands: after the wait the button says "Remove All" again. */
export function armed(state: ResetState, at: number) {
  return state.status === "armed" && at - state.at <= RESET_WAIT_MS
}

/** What a press does to the button, and whether this press is the one that takes everything back. */
export function resetOf(state: ResetState, press: { readonly at: number }): { state: ResetState; run: boolean } {
  if (armed(state, press.at)) return { state: IDLE_RESET, run: true }

  return { state: { status: "armed", at: press.at }, run: false }
}
