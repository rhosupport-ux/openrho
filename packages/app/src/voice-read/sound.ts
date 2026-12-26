/**
 * The sound a voice is made from: whatever the microphone or a file gave us, as the one thing the voice service reads —
 * 24 kHz mono 16-bit WAV. Nothing here touches a browser, so it is all measured by its own tests.
 */

/** What the voice service reads, and what the web page sends it. */
export const RATE = 24_000

/** A clip the service takes: a second is the least it can hear a sentence in. */
export const MIN_SECONDS = 1

/** The most it takes, as the page says: "Record about 15 seconds", and never past half a minute. */
export const MAX_SECONDS = 30

/** How loud a clip has to be somewhere to be a voice rather than a room. */
export const QUIET = 0.02

/** Two channels or more, as one: the average of them, so nothing said on one side is lost. */
export function mono(channels: readonly Float32Array[]): Float32Array {
  const first = channels[0]

  if (!first) return new Float32Array(0)

  if (channels.length === 1) return first

  const one = new Float32Array(first.length)

  for (let at = 0; at < one.length; at++) {
    let sum = 0

    for (const channel of channels) sum += channel[at] ?? 0
    one[at] = sum / channels.length
  }

  return one
}

/**
 * The same sound at 24 kHz. Each new sample is the average of the slice of the old one it stands for, which is what
 * keeps a faster recording from folding its own high notes back into the voice (and reads a slower one as a line).
 */
export function at24k(samples: Float32Array, rate: number): Float32Array {
  if (rate === RATE) return samples

  if (!(rate > 0) || samples.length === 0) return new Float32Array(0)

  const length = Math.max(1, Math.round((samples.length * RATE) / rate))
  const step = rate / RATE
  const out = new Float32Array(length)

  for (let at = 0; at < length; at++) {
    const from = at * step
    const to = from + step
    let sum = 0
    let weight = 0

    for (let sample = Math.floor(from); sample < Math.ceil(to); sample++) {
      const shared = Math.min(to, sample + 1) - Math.max(from, sample)

      if (shared <= 0) continue
      sum += (samples[sample] ?? 0) * shared
      weight += shared
    }

    out[at] = weight ? sum / weight : 0
  }

  return out
}

/** 24 kHz mono 16-bit WAV: the header a reader needs, then each sample as a whole number, clipped at the ends. */
export function wavBytes(samples: Float32Array): Uint8Array {
  const size = samples.length * 2
  const file = new Uint8Array(44 + size)
  const view = new DataView(file.buffer)
  const word = (at: number, text: string) => file.set(new TextEncoder().encode(text), at)

  word(0, "RIFF")
  view.setUint32(4, 36 + size, true)
  word(8, "WAVEfmt ")
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, RATE, true)
  view.setUint32(28, RATE * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  word(36, "data")
  view.setUint32(40, size, true)

  for (let at = 0; at < samples.length; at++) {
    view.setInt16(44 + at * 2, Math.max(-1, Math.min(1, samples[at]!)) * 32_767, true)
  }

  return file
}

/**
 * The microphone's pieces as one clip. A recording that stops itself at the limit runs a moment past it (the clock is
 * looked at, not wired to the sound), and the service takes not one sample more: what is over is left out.
 */
export function joined(pieces: readonly Int16Array[]): Float32Array {
  const sound = new Float32Array(Math.min(MAX_SECONDS * RATE, pieces.reduce((sum, piece) => sum + piece.length, 0)))
  let at = 0

  for (const piece of pieces) {
    for (let sample = 0; sample < piece.length && at < sound.length; sample++) sound[at++] = piece[sample]! / 32_768
  }

  return sound
}

/** How long the sound is, at 24 kHz. */
export function seconds(samples: Float32Array): number {
  return samples.length / RATE
}

/** The loudest single sample, 0 to 1: a clip whose loudest part is a whisper has nothing to copy. */
export function loudest(samples: Float32Array): number {
  let most = 0

  for (const sample of samples) most = Math.max(most, Math.abs(sample))

  return most
}
