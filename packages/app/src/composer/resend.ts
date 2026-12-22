import { createEffect, createSignal, on } from "solid-js"

/**
 * Holds a message that no model could take, and sends it by itself, once, when one can. A message changed since Send
 * was pressed is not sent: the person is still writing it.
 */
export function createResend(input: { ready: () => boolean; draft: () => string; send: () => void }) {
  const [held, setHeld] = createSignal<string>()

  createEffect(
    on([held, input.ready], ([text, ready]) => {
      if (text === undefined || !ready) return
      setHeld(undefined)

      if (input.draft() === text) input.send()
    }),
  )

  return { hold: () => void setHeld(input.draft()), held: () => held() !== undefined }
}
