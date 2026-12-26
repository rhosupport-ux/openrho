import { createSignal, untrack } from "solid-js"

/** What stands at the right of a chat has two buttons: the browser's own, and the panel's. */
export type SideDoor = "browser" | "panel"

/**
 * `usage` is the page of what a chat holds and cost, which the box's own pill opens. A terminal is asked for by its
 * tab, the one a program was just started in.
 */
type Wish = SideDoor | "usage" | `terminal:${string}`

// The side panel belongs to a chat, and New Chat is none yet. Its buttons make the chat first and leave here what the
// person asked for, which that chat opens as soon as it can.
const [asked, setAsked] = createSignal<{ readonly sessionID: string; readonly door: Wish }>()

export function askSide(sessionID: string, door: Wish) {
  setAsked({ sessionID, door })
}

/** What this chat was asked to open. Reactive. */
export function askedSide(sessionID: string | undefined) {
  const value = asked()

  return value && value.sessionID === sessionID ? value.door : undefined
}

export function answerSide(sessionID: string) {
  if (untrack(asked)?.sessionID === sessionID) setAsked(undefined)
}
