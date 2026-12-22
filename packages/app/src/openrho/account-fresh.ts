import { makeEventListener } from "@solid-primitives/event-listener"
import { onCleanup } from "solid-js"

/** Coming back to the window more often than this asks once. */
const FOCUS_GAP_MS = 5_000

/** While the account can't pay for an answer, how often its credit is read again: it is being bought right now. */
const EMPTY_GAP_MS = 30_000

/** Whether the account is read again now: on coming back to the window, and by the clock while it is out of credit. */
export function asksAgain(state: { last: number; now: number; focused: boolean; empty: boolean }) {
  const waited = state.now - state.last

  return state.focused ? waited >= FOCUS_GAP_MS : state.empty && waited >= EMPTY_GAP_MS
}

/** Reads the account again when the person comes back (from the shop, the browser), and while it is out of credit. */
export function useFreshAccount(input: { signedIn: () => boolean; empty: () => boolean; ask: () => void }) {
  let last = Date.now()

  const consider = (focused: boolean) => {
    if (!input.signedIn() || !asksAgain({ last, now: Date.now(), focused, empty: input.empty() })) return
    last = Date.now()
    input.ask()
  }

  makeEventListener(window, "focus", () => consider(true))
  const timer = setInterval(() => consider(false), FOCUS_GAP_MS)
  onCleanup(() => clearInterval(timer))
}
