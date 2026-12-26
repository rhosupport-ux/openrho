import { makeEventListener } from "@solid-primitives/event-listener"
import { createEffect, on, onCleanup } from "solid-js"

/** Coming back to the window more often than this asks once. */
const FOCUS_GAP_MS = 5_000

/** While the account can't pay for an answer, how often its credit is read again: it is being bought right now. */
const EMPTY_GAP_MS = 30_000

/** While an agent works, how often what is left is read again: the number moves with the work. */
const WORK_GAP_MS = 15_000

/** So long after the last chat stops, what its last step cost has been counted. */
const SETTLED_MS = 3_000

/** Whether the account is read again now: on coming back to the window, and by the clock while it is out of credit or an agent works. */
export function asksAgain(state: { last: number; now: number; focused: boolean; empty: boolean; working: boolean }) {
  const waited = state.now - state.last

  if (state.focused) return waited >= FOCUS_GAP_MS

  return (state.working && waited >= WORK_GAP_MS) || (state.empty && waited >= EMPTY_GAP_MS)
}

/**
 * Reads the account again when the person comes back (from the shop, the browser), while it is out of credit, while an
 * agent works, and once more when the work is over.
 */
export function useFreshAccount(input: {
  signedIn: () => boolean
  empty: () => boolean
  working: () => boolean
  ask: () => void
}) {
  let last = Date.now()

  const consider = (focused: boolean) => {
    if (
      !input.signedIn() ||
      !asksAgain({ last, now: Date.now(), focused, empty: input.empty(), working: input.working() })
    )
      return
    ask()
  }

  const ask = () => {
    last = Date.now()
    input.ask()
  }

  createEffect(
    on(input.working, (now, before) => {
      if (now || !before) return
      const timer = setTimeout(() => input.signedIn() && ask(), SETTLED_MS)
      onCleanup(() => clearTimeout(timer))
    }),
  )

  makeEventListener(window, "focus", () => consider(true))
  const timer = setInterval(() => consider(false), FOCUS_GAP_MS)
  onCleanup(() => clearInterval(timer))
}
