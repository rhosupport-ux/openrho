import { createSignal } from "solid-js"
import { isFormAlreadySettledError, isFormNotFoundError } from "@openrho/client/promise"
import { Ring } from "@openrho/schema/ring"

export type Ringing = {
  readonly id: string
  readonly server: string
  readonly sessionID: string
  readonly who: string
  readonly why: string
  /** Sends the person's answer to the agent that rings. */
  readonly reply: (answer: string) => Promise<unknown>
}

type Form = {
  readonly id: string
  readonly sessionID: string
  readonly metadata?: { readonly [key: string]: unknown }
}

const [rings, setRings] = createSignal<readonly Ringing[]>([])

/** A form came from a server: only a ring rings. */
export function ringCame(server: string, form: Form, reply: Ringing["reply"]) {
  if (form.metadata?.kind !== Ring.kind || rings().some((item) => item.id === form.id)) return false
  setRings((list) => [
    ...list,
    {
      id: form.id,
      server,
      sessionID: form.sessionID,
      who: String(form.metadata?.who ?? ""),
      why: String(form.metadata?.why ?? ""),
      reply,
    },
  ])
  return true
}

/** It was answered, taken back or ran out. */
export function ringGone(id: string) {
  setRings((list) => (list.some((item) => item.id === id) ? list.filter((item) => item.id !== id) : list))
}

/**
 * Sends the person's answer. The card goes once the agent has it or the ring is over; a send that did not get
 * through keeps the card and says false.
 */
export function answerRing(ring: Ringing, text: string) {
  return ring.reply(text).then(
    () => (ringGone(ring.id), true),
    (error) => {
      if (!isFormAlreadySettledError(error) && !isFormNotFoundError(error)) return false
      ringGone(ring.id)
      return true
    },
  )
}

export { rings }
