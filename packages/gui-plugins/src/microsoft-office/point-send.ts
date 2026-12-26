import type { Pointed } from "./pointed"

/**
 * Sends what is pointed at, once, although reading the part can take a moment: a second press meanwhile does nothing,
 * Escape calls it off, and nothing goes into a chat other than the one it was sent from. Resolves whether it went.
 */
export function pointSender(input: {
  part: () => Promise<Pointed> | Pointed
  session: () => string | undefined
  deliver: (part: Pointed, comment: string, send: boolean) => boolean
}) {
  let turn = 0
  let busy = false

  return {
    cancel() {
      turn++
      busy = false
    },
    async put(comment: string, send: boolean) {
      if (!comment || busy) return false
      const mine = ++turn
      const session = input.session()

      busy = true

      try {
        const part = await input.part()

        return mine === turn && input.session() === session && input.deliver(part, comment, send)
      } finally {
        if (mine === turn) busy = false
      }
    },
  }
}
