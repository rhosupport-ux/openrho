import { createSignal } from "solid-js"
import { Ring } from "@openrho/schema/ring"

/** Talking is the desktop app's: it takes the ears and the voice only that app brings. */
export const canTalk = (platform: { platform: string; dictation?: unknown; voice?: unknown }) =>
  platform.platform === "desktop" && !!platform.dictation && !!platform.voice

/** What the Answer button tells the agent: nothing is read aloud where there is no voice. */
export const pickUp = (talks: boolean) => (talks ? Ring.ANSWERED : Ring.OPENED)

// A call or a talk asked for from outside a message box: the phone button in the side bar, the Answer button of a
// ringing card. The box on screen takes it.
const [wanted, setWanted] = createSignal<{ readonly session?: string }>()

export const dialled = wanted

/** How long a press waits for a box to take it. Past that it must not fire: the microphone opens on a press only. */
export const WAIT = 4000

/** A call the orb asked for may have started the app: its box and its model take that much longer to be there. */
export const STARTING = 60_000

/** Whether a box can place a call: models to take the voice from, and a chat, or a model to start one with. */
export const canPlace = (box: { models: number; chat: unknown; model: unknown }) =>
  box.models > 0 && !!(box.chat || box.model)

let ends: ReturnType<typeof setTimeout> | undefined

function ask(want: { session?: string }, gaveUp?: () => void, wait = WAIT) {
  clearTimeout(ends)
  setWanted(want)
  ends = setTimeout(() => {
    if (!wanted()) return
    setWanted(undefined)
    gaveUp?.()
  }, wait)
}

/** Call Rho, from whatever box is there. */
export const dial = (gaveUp?: () => void) => ask({}, gaveUp)

/** The same, from a place with no box of its own: when no box on screen takes it, a new chat does. */
export function ring(newChat: () => void, gaveUp?: () => void, wait?: number) {
  ask({}, gaveUp, wait)
  if (dialled()) newChat()
}

// The talk that reaches the caller's chat learns that it was called, also when it was open on another chat already.
let rung: { readonly session: string; readonly until: number } | undefined

/** How long an answer is remembered for the talk: it has to open a microphone and connect first. */
const REMEMBERED = 60_000

/** Talk in this chat: an answered ring's, and no other. */
export function talkTo(session: string) {
  rung = { session, until: Date.now() + REMEMBERED }
  ask({ session })
}

/** Whether this chat's ring was just answered. */
export const rang = (session: string) => rung?.session === session && Date.now() <= rung.until

/** True once, for the talk that reaches the caller's chat. */
export function takeRing(session: string) {
  if (!rang(session)) return false
  rung = undefined

  return true
}

/** True for the one box that gets to place it. `here` is that box's chat. */
export function taken(here?: string) {
  const want = wanted()
  if (!want || (want.session && want.session !== here)) return false
  clearTimeout(ends)
  setWanted(undefined)
  return true
}
