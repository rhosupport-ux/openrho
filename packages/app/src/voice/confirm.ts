import { createSignal } from "solid-js"

// What a talk does to a chat in the person's name waits for their own tap. The model that asks has read what chats,
// files and pages say, and any of that may be words planted to steer it: only the screen's card can say yes.

export type VoiceAct = {
  readonly kind: "send" | "stop" | "start" | "answer"
  /** The chat by the name the person knows it, or the folder a new one would work in. */
  readonly chat: string
  /** Exactly what would be sent or answered. */
  readonly words?: string
}

export type VoiceAllow = (act: VoiceAct, signal: AbortSignal) => Promise<boolean>

type Wanted = VoiceAct & { readonly answer: (yes: boolean) => void }

const [wanted, setWanted] = createSignal<Wanted>()

export { wanted }

/** Takes back an open question as a no. */
export function refuseWanted() {
  wanted()?.answer(false)
}

/** Puts the card up. `asked` hears that it did: it is only on the screen. A newer card answers an older one with no. */
export function askFirst(act: VoiceAct, signal: AbortSignal, asked?: () => void) {
  refuseWanted()

  if (signal.aborted) return Promise.resolve(false)

  return new Promise<boolean>((resolve) => {
    const answer = (yes: boolean) => {
      signal.removeEventListener("abort", refuse)

      if (wanted()?.answer === answer) setWanted(undefined)
      resolve(yes)
    }

    const refuse = () => answer(false)
    signal.addEventListener("abort", refuse, { once: true })
    setWanted({ ...act, answer })
    asked?.()
  })
}
