import { createSignal } from "solid-js"

/** What a live talk reads aloud is called this in the window's one reader. */
export const TALK_KEY = "talk:"

/** The short words a talk says while it waits are called this, after TALK_KEY. */
export const SOON_KEY = `${TALK_KEY}soon:`

/** An answer is being said aloud, which the person may cut in on; a short word while it thinks is not one. */
export const answering = (key: string | undefined) => !!key?.startsWith(TALK_KEY) && !key.startsWith(SOON_KEY)

/** What the talk says about the other chats, on its own, is called this after TALK_KEY. */
export const NEWS = "chats-"

/** A voice nobody asked for just now: it must not look like an answer. */
export const barging = (key: string | undefined) => !!key?.startsWith(`${TALK_KEY}${NEWS}`)

const [talking, setTalking] = createSignal(false)

const [size, setSize] = createSignal<"float" | "card">("float")

// The card made way for the Settings pages and comes back with the app. Kept here: a restart draws the talk anew.
const [away, setAway] = createSignal(false)

const [first, setFirst] = createSignal<{ begin: () => void; settings: () => void }>()

export {
  away,
  setAway,
  /** The first press on the wave: what a live talk is, before it starts. */
  first,
  setFirst,
  setSize,
  setTalking,
  size,
  /** A live talk is open: nothing else reads aloud by itself or keeps the microphone. */
  talking,
}
