import type { ServerApi } from "@/runtime/server/api"
import type { VoiceChunk, VoicePlatform } from "@/runtime/platform/voice"
import { spokenPieces, spokenText } from "./spoken"

export type MakerChoice = { readonly maker: string; readonly model: string; readonly voice?: string }

type Speech = ServerApi["experimental"]["voice"]["speech"]

// Whole samples, and not a call per crumb: a tenth of a second at the usual rate.
const PIECE_BYTES = 4_800

const bytes = (base64: string) => Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0))

function joined(parts: readonly Uint8Array[]) {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0))
  let at = 0

  for (const part of parts) {
    all.set(part, at)
    at += part.length
  }

  return all
}

/** Sound of a kind only a player can open, as the raw sound the reader plays. */
export async function decoded(sound: Uint8Array): Promise<VoiceChunk> {
  const context = new OfflineAudioContext(1, 1, 24_000)
  const audio = await context.decodeAudioData(sound.slice().buffer)
  const samples = Int16Array.from(audio.getChannelData(0), (value) => Math.max(-1, Math.min(1, value)) * 32_767)

  return { done: false, sampleRate: audio.sampleRate, samples: new Uint8Array(samples.buffer) }
}

/** One text spoken by a maker, piece by piece as it comes. It ends by itself only when all of it was there. */
async function* spoken(
  speech: Speech,
  choice: MakerChoice,
  text: string,
  signal: AbortSignal,
  open: typeof decoded,
): AsyncGenerator<VoiceChunk> {
  let start: { format: string; sampleRate: number } | undefined
  let held: Uint8Array[] = []
  let size = 0
  let whole = false

  for await (const event of speech({ ...choice, text, format: "pcm" }, { signal })) {
    if (event.type === "error") throw new Error(event.message)

    if (event.type === "speech.start") {
      start = { format: event.format, sampleRate: event.sampleRate ?? 24_000 }
      continue
    }

    if (event.type === "speech.audio.done") {
      whole = true
      break
    }

    const piece = bytes(event.audio)
    held.push(piece)
    size += piece.length

    if (start?.format !== "pcm" || size < PIECE_BYTES) continue
    const all = joined(held)
    // A sample is two bytes, and a piece may end between them.
    const even = all.length - (all.length % 2)
    held = [all.slice(even)]
    size = held[0]!.length
    yield { done: false, sampleRate: start.sampleRate, samples: all.slice(0, even) }
  }

  if (!whole) throw new Error("The voice broke off. Try again.")
  const rest = joined(held)

  if (rest.length < 2 || !start) return

  yield start.format === "pcm"
    ? { done: false, sampleRate: start.sampleRate, samples: rest.slice(0, rest.length - (rest.length % 2)) }
    : await open(rest)
}

/**
 * The desktop's voice, or a maker's the person has a key for: the engine on this computer asks it, so the key never
 * comes into the window.
 */
export function withOwnVoice(
  voice: VoicePlatform,
  own: { mouth: () => MakerChoice | undefined; speech: () => Speech | undefined },
  open: typeof decoded = decoded,
): VoicePlatform {
  let reading: { id: number; quit: AbortController; frames: AsyncGenerator<VoiceChunk> } | undefined
  // The desktop counts its own readings upwards.
  let count = 0

  const quit = () => {
    reading?.quit.abort()
    reading = undefined
  }

  const read = async function* (choice: MakerChoice, text: string, signal: AbortSignal) {
    const speech = own.speech()

    if (!speech) throw new Error("OpenRho is still starting. Try again in a moment.")
    const pieces = spokenPieces(spokenText(text))

    const ask = (piece: string | undefined) => {
      if (piece === undefined) return
      const frames = spoken(speech, choice, piece, signal, open)
      const first = frames.next()
      // Heard where it is awaited; a piece asked for ahead must not fail on its own.
      first.catch(() => {})

      return { frames, first }
    }

    let coming = ask(pieces[0])

    for (let index = 1; coming; index++) {
      const { frames, first } = coming
      let next = await first
      // Asked for once this one speaks, so there is no gap between the two.
      coming = ask(pieces[index])

      while (!next.done) {
        yield next.value
        next = await frames.next()
      }
    }
  }

  return {
    ...voice,
    // Nothing has to be downloaded for it, whatever the desktop's own voice still needs.
    state: () =>
      voice
        .state()
        .then((reply) =>
          own.mouth() && reply.state ? { ...reply, state: { ...reply.state, output: "provider" } } : reply,
        ),
    async speakStart(text, voiceOf) {
      quit()
      const choice = own.mouth()

      // A voice picked by name is one of this computer's own.
      if (!choice || (voiceOf && typeof voiceOf !== "string")) return voice.speakStart(text, voiceOf)
      const stopped = new AbortController()
      reading = { id: --count, quit: stopped, frames: read(choice, text, stopped.signal) }

      return reading.id
    },
    async speakNext(id) {
      if (id >= 0) return voice.speakNext(id)

      if (reading?.id !== id) return { done: true }
      const { frames, quit: stopped } = reading

      try {
        const next = await frames.next()

        return next.done ? { done: true } : next.value
      } catch (error) {
        if (stopped.signal.aborted) return { done: true }

        return { done: true, error: error instanceof Error ? error.message : String(error) }
      }
    },
    stop() {
      quit()

      return voice.stop()
    },
  }
}
