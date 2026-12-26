import { createStretch } from "@openrho/app/voice-stretch"

const SLOWEST = 0.5
const FASTEST = 3

/** What was typed after /play. */
export function playRequest(input: string) {
  const word = input.trim().toLowerCase()

  if (!word) return { type: "toggle" as const }
  if (word === "stop" || word === "voice") return { type: word }
  const speed = Number(word.replace(/x$/, ""))

  return speed >= SLOWEST && speed <= FASTEST ? { type: "speed" as const, speed } : { type: "help" as const }
}

export const speedOf = (saved: number | undefined) => saved ?? 1

type Message = {
  readonly type: string
  readonly content?: readonly { readonly type: string; readonly text?: string }[]
}

/** The text of the newest answer that says anything: tool calls and thoughts are not for the ear. */
export function lastAnswer(messages: readonly Message[]) {
  return messages
    .map((message) =>
      message.type === "assistant"
        ? (message.content ?? []).flatMap((part) => (part.type === "text" && part.text?.trim() ? [part.text] : []))
        : [],
    )
    .findLast((texts) => texts.length)
    ?.join("\n\n")
}

type Event = {
  readonly type: string
  readonly format?: string
  readonly sampleRate?: number
  readonly audio?: string
  readonly message?: string
}

export type Chunk = { format: "pcm" | "mp3"; sampleRate: number; bytes: Uint8Array }

const floats = (samples: Float32Array) => new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength)

/**
 * The pieces of a text as one run of sound: raw samples as 32-bit floats (what the terminal's player takes), made
 * faster or slower at the same pitch; anything else passes through as it came.
 */
export async function* sound(input: {
  pieces: readonly string[]
  speed: number
  speak: (text: string) => AsyncIterable<Event>
}): AsyncGenerator<Chunk> {
  let stretch: ReturnType<typeof createStretch> | undefined
  let rate = 24_000

  for (const piece of input.pieces) {
    let format: Chunk["format"] = "pcm"
    // A sample is two bytes, and a piece of sound may end between them.
    let half = new Uint8Array(0)
    let whole = false

    for await (const event of input.speak(piece)) {
      if (event.type === "error") throw new Error(event.message)

      if (event.type === "speech.start") {
        format = event.format === "pcm" ? "pcm" : "mp3"
        rate = event.sampleRate ?? 24_000
        continue
      }

      if (event.type === "speech.audio.done") {
        whole = true
        break
      }

      const bytes = Buffer.concat([half, Buffer.from(event.audio ?? "", "base64")])

      if (format === "mp3") {
        yield { format, sampleRate: rate, bytes }
        continue
      }

      const even = bytes.length - (bytes.length % 2)
      half = bytes.subarray(even)
      const wave = Float32Array.from({ length: even / 2 }, (_, index) => bytes.readInt16LE(index * 2) / 32_768)
      stretch ??= input.speed === 1 ? undefined : createStretch(input.speed, rate)
      const out = stretch ? stretch.push(wave) : wave

      if (out.length) yield { format, sampleRate: rate, bytes: floats(out) }
    }

    if (!whole) throw new Error("The voice broke off. Try again.")
  }

  const rest = stretch?.end()

  if (rest?.length) yield { format: "pcm", sampleRate: rate, bytes: floats(rest) }
}
