/** The short words a live talk says while it waits, made ahead in its own voice and kept per voice and speed. */
import type { Agent } from "@openrho/schema/agent"
import type { VoicePlatform } from "@/runtime/platform/voice"
import type { Piece } from "@/voice-read/reader"
import type { SoonWord } from "./soon"

const WORDS = ["mmhm", "second", "see", "still"] as const satisfies readonly SoonWord[]

/** Only a talk through an open chat says the short words; for any other they would be made (and paid for) unheard. */
export const saysSoon = (transport?: { type: string }) => transport?.type === "session"

export function createSoonWords(input: {
  voice: VoicePlatform
  /** A real sentence has the voice now, so nothing is made that could cut it or be cut by it. */
  busy: () => boolean
  rate: () => number
}) {
  const kept = new Map<string, ReadonlyMap<SoonWord, readonly Piece[]>>()
  // One at a time: the voice host makes one text at a time, and a second ask would end the first.
  let queue: Promise<unknown> = Promise.resolve()

  const key = (selection: Agent.Voice | undefined) => `${JSON.stringify(selection ?? null)}@${input.rate()}`

  const make = async (text: string, selection?: Agent.Voice) => {
    const id = await input.voice.speakStart(text, selection)
    const pieces: Piece[] = []

    for (;;) {
      const chunk = await input.voice.speakNext(id)

      if (chunk.error) throw new Error(chunk.error)

      if (chunk.done || !chunk.samples || !chunk.sampleRate) return pieces
      pieces.push({ samples: chunk.samples, sampleRate: chunk.sampleRate })
    }
  }

  return {
    /** Makes every word for this voice and speed, once, in a quiet moment; a reading that starts meanwhile wins. */
    prepare(selection: Agent.Voice | undefined, texts: Record<SoonWord, string>) {
      const at = key(selection)

      if (kept.has(at)) return

      queue = queue
        .then(async () => {
          if (kept.has(at) || input.busy()) return
          const words = new Map<SoonWord, readonly Piece[]>()

          for (const word of WORDS) {
            // Checked right before the ask: from here to the voice host nothing else can take the voice.
            if (input.busy()) return
            words.set(word, await make(texts[word], selection))
          }

          // A reading that started meanwhile cut the last word short, so nothing is kept.
          if (!input.busy()) kept.set(at, words)
        })
        .catch(() => {
          // A voice that cannot make them now stays quiet; the next quiet moment tries again.
        })
    },
    /** The sound of a word for this voice and speed, when it was made. */
    word(selection: Agent.Voice | undefined, word: SoonWord) {
      return kept.get(key(selection))?.get(word)
    },
  }
}
