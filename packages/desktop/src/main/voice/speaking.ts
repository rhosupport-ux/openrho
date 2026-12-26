import type { Frame } from "@openrho/voice-kit"
import type { Agent } from "@openrho/schema/agent"

const message = (error: unknown) => (error instanceof Error ? error.message : String(error))

// 16-bit mono is half the bytes of the engine's floats and all the window needs.
function pcm(frame: Frame) {
  const samples = Int16Array.from(frame.samples, (value) => Math.max(-32768, Math.min(32767, value * 32768)))

  return new Uint8Array(samples.buffer)
}

type Host = {
  speak(text: string, voice?: Agent.Voice): AsyncGenerator<Frame>
  stop(): void
  describe?(): Record<string, string>
}

type Reading = { id: number; frames: AsyncGenerator<Frame>; began: number; characters: number; sounded?: number }

/** The log's lines for a reading: that it started, and how it went. Never its words. */
export type SpeakingLog = (line: string, data: Record<string, string | number>) => void

/** The one reading in progress, pulled piece by piece by the window. */
export function createSpeaking(
  host: { make: () => Host; current: () => Host | undefined },
  log: SpeakingLog = () => {},
) {
  let reading: Reading | undefined
  let count = 0

  const report = (line: string, done: Reading, more: Record<string, string> = {}) =>
    log(line, {
      characters: done.characters,
      firstPieceMs: done.sounded ?? "none",
      tookMs: Date.now() - done.began,
      ...host.current()?.describe?.(),
      ...more,
    })

  const end = (line: string, more?: Record<string, string>) => {
    if (reading) report(line, reading, more)
    reading = undefined
  }

  const stop = () => {
    const stopped = reading
    end("reading aloud stopped")
    // Closing the generator lets the voice stop making sound now, not at its next piece.
    void stopped?.frames.return(undefined)
    // Stopping never makes the host.
    host.current()?.stop()
  }

  return {
    stop,
    start(text: string, choice?: Agent.Voice) {
      stop()

      // Made inside the generator, so a host that cannot start is reported by the first `next`.
      const frames = (async function* () {
        const voice = host.make()
        log("reading aloud started", { characters: text.length, ...voice.describe?.() })
        yield* voice.speak(text, choice)
      })()

      reading = { id: ++count, frames, began: Date.now(), characters: text.length }

      return reading.id
    },
    async next(id: number) {
      const mine = reading

      if (mine?.id !== id) return { done: true }

      try {
        const next = await mine.frames.next()

        // Stopped while this piece was being made: it is not played, and the voice is closed.
        if (reading !== mine) {
          void mine.frames.return(undefined)

          return { done: true }
        }

        if (next.done) {
          if (reading === mine) end("reading aloud finished")

          return { done: true }
        }

        mine.sounded ??= Date.now() - mine.began

        return { done: false, sampleRate: next.value.sampleRate, samples: pcm(next.value) }
      } catch (error) {
        // A reading that was stopped or replaced has no error worth reporting: it is already over.
        if (reading !== mine) return { done: true }

        end("reading aloud failed", { reason: message(error) })

        return { done: true, error: message(error) }
      }
    },
  }
}
