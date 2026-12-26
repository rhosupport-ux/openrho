/**
 * Dictation on this computer, one sentence at a time. The model reads whole clips, so the sentence being spoken is read
 * again as it grows: words show while the person talks, and a pause settles them. The model's own word times say where
 * the pause is, so nothing else has to listen for silence. The engine process passes `read` in.
 */
export type Reading = {
  text: string
  /** Seconds from the start of the clip to its last word; undefined when it heard none. */
  lastWord?: number
}

export type Words = {
  /** Finished sentences. Only ever grows. */
  settled: string
  /** The sentence being spoken, still changing. */
  live: string
}

const RATE = 16_000
const samplesIn = (seconds: number) => Math.round(seconds * RATE)

const PAUSE = 1
// A sentence this long is settled at its quietest moment, so reading it again stays quick.
const LONGEST = 15
const EARLIEST_CUT = 8
// Kept in front of the next words while nobody speaks, so a soft first sound is not lost.
const LEAD = 0.6
const FRESH = 0.4

export function createListening(read: (samples: Float32Array) => Reading) {
  let clip = new Float32Array(0)
  let settled = ""
  let live = ""
  let unread = 0

  const settle = (text: string, end: number) => {
    settled = [settled, text].filter(Boolean).join(" ")
    live = ""
    clip = clip.slice(end)
  }

  return {
    words: (): Words => ({ settled, live }),
    /** Adds 16 kHz mono sound. True once there is enough new sound to be worth reading. */
    hear(samples: Float32Array) {
      const next = new Float32Array(clip.length + samples.length)
      next.set(clip)
      next.set(samples, clip.length)
      clip = next
      unread += samples.length

      return unread >= samplesIn(FRESH)
    },
    /** Reads what was heard so far. True when the words changed. */
    read() {
      const before = settled + live
      const reading = read(clip)
      unread = 0

      if (reading.lastWord === undefined) {
        live = ""
        clip = clip.slice(Math.max(0, clip.length - samplesIn(LEAD)))

        return before !== settled
      }

      live = reading.text
      const silence = clip.length / RATE - reading.lastWord

      if (silence >= PAUSE) settle(reading.text, clip.length - samplesIn(Math.min(LEAD, silence / 2)))

      if (clip.length >= samplesIn(LONGEST)) {
        const cut = quietest(clip, samplesIn(EARLIEST_CUT), clip.length - samplesIn(0.5))
        settle(read(clip.slice(0, cut)).text, cut)
        live = read(clip).text
      }

      return before !== settled + live
    },
    /** The person stopped talking: settles the last sentence and gives the whole text. */
    finish() {
      settle(clip.length ? read(clip).text : "", clip.length)

      return settled
    },
  }
}

/** The middle of the quietest fifth of a second between two samples. */
function quietest(samples: Float32Array, from: number, to: number) {
  const size = samplesIn(0.2)
  const starts = Array.from({ length: Math.floor((to - from) / size) }, (_, index) => from + index * size)
  const loudness = starts.map((start) =>
    samples.subarray(start, start + size).reduce((sum, value) => sum + value * value, 0),
  )

  return starts[loudness.indexOf(Math.min(...loudness))] + size / 2
}
