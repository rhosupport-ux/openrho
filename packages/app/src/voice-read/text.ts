import { spokenText } from "./spoken"

const LEAST_LETTERS = 20

const letters = (text: string) => (text.match(/[\p{L}\p{N}]/gu) ?? []).length

/**
 * Turns a growing text into sentences to say, each once. Pass the whole text each time. A sentence counts when
 * something follows it: "It took 3." may still become "3.5 seconds".
 */
export function createSpokenText() {
  let emitted = 0

  return {
    push(markdown: string, finished = false) {
      const text = spokenText(markdown)
      const parts = text.split(/(?<=[.!?…]["')\]]*)\s+|\n+/).filter(Boolean)
      const complete = finished ? parts : parts.slice(0, -1)
      const sentences: string[] = []
      let held = ""

      for (const [index, part] of complete.entries()) {
        held = `${held} ${part}`.trim()

        if (letters(held) < LEAST_LETTERS && !(finished && index === complete.length - 1)) continue
        sentences.push(held)
        held = ""
      }

      const fresh = sentences.slice(emitted)
      emitted = Math.max(emitted, sentences.length)

      return fresh
    },
  }
}
