/**
 * Watches the sound of one reading against its text and says whether it is still that text or has run wild.
 *
 * Two signs, both cheap: sound that is far longer than the text can be, and one stretch of sound that comes again
 * and again (a loop) or one steady tone that never changes. Silence is not wild: it ends by itself. The watcher is
 * fed the pieces the voice host hands over, before any speed is applied, so a faster reading cannot hide a loop.
 *
 * Work per piece grows with the piece, not with the reading: each sample is looked at once, and the repeat search
 * only walks the last few seconds of small feature frames.
 */

/** What the sound is doing that the text cannot explain. */
export type WildReason = "long" | "repeat" | "tone"

export type WildVerdict = { state: "fine" } | { state: "wild"; reason: WildReason }

/** A piece of sound as the voice host hands it over: 16-bit mono, lowest byte first. */
export type WildPiece = { samples: Uint8Array; sampleRate: number }

/** A window of 20 ms, stepped every 10 ms: fine enough to catch a half second loop, coarse enough to cost little. */
const FRAME = 0.02

const HOP = 0.01

/** Below this loudness (RMS of the samples) a frame is silence, not sound. */
const QUIET = 0.006

/** A few bands, spread through speech: enough to tell a tone from words, and from another tone. */
const BANDS = [200, 500, 1200, 2400, 3600]

/** The longest history the repeat search looks at: four stretches of up to three seconds. */
const HISTORY = 12

/**
 * A loop is a stretch of half a second to three seconds that comes again at least four times in a row. The 2.4 s
 * span keeps four half-second laughs ("ha ha ha ha") from counting as a loop.
 */
const LOOP = { shortest: 0.5, longest: 3, least: 4, span: 2.4 }

/** One steady tone for over four seconds is a hum, not a voice. */
const STEADY = 4

/** How close two frames must be to count as the same sound. Log10 values: 0.2 is about 5 dB. */
const NEAR = { loud: 0.2, band: 0.35 }

const TONE = { loud: 0.2, band: 0.35 }

/** How often the repeat search runs, in frames: ten times a second is soon enough to stop a loop. */
const LOOK = 10

/** A generous slowest voice: one unit per quarter second, and a few seconds on top for pauses. */
const SPEECH = { units: 4, pad: 3 }

/**
 * A pure watcher for one reading. Made with the text it should say; feed it each piece as it arrives and it answers
 * "fine" or "wild" with the reason. It never looks back at the whole reading.
 */
export function createWild(text: string) {
  const budget = secondsFor(text)
  const quiet = Math.log10(QUIET + 1e-6)
  let rate = 0
  let frame = 0
  let hop = 0
  let bands: number[] = []
  let window: Float64Array = new Float64Array(0)
  let windowSum = 0
  let held = new Float64Array(0)
  let history: Float64Array[] = []
  let heard = 0
  let tick = 0
  let steady: Float64Array | undefined
  let steadyFrom = 0
  let verdict: WildVerdict | undefined

  const configure = (next: number) => {
    rate = next
    frame = Math.max(8, Math.round(next * FRAME))
    hop = Math.max(4, Math.round(next * HOP))
    bands = BANDS.map((hertz) => Math.min(hertz, next * 0.42))
    window = new Float64Array(frame)
    windowSum = 0

    for (let at = 0; at < frame; at++) {
      const value = 0.5 - 0.5 * Math.cos((2 * Math.PI * at) / (frame - 1))
      window[at] = value
      windowSum += value
    }
  }

  // [loudness, zero crossings a second, one value per band, the strongest band, and its value]. The last three are
  // what a steady tone keeps while the weak bands around it wander with the phase of the sound.
  const features = (samples: Float64Array) => {
    let sum = 0
    let crossings = 0

    for (const [at, sample] of samples.entries()) {
      sum += sample * sample

      if (at && (sample >= 0) !== (samples[at - 1]! >= 0)) crossings++
    }

    const out = new Float64Array(4 + bands.length)
    out[0] = Math.log10(Math.sqrt(sum / frame) + 1e-6)
    out[1] = (crossings * rate) / (2 * frame)
    out[out.length - 1] = -Infinity

    for (const [index, hertz] of bands.entries()) {
      const angle = (2 * Math.PI * hertz) / rate
      const coefficient = 2 * Math.cos(angle)
      let last = 0
      let before = 0
      let value = 0

      for (let at = 0; at < frame; at++) {
        value = samples[at]! * window[at]! + coefficient * last - before
        before = last
        last = value
      }

      const real = last - before * Math.cos(angle)
      const imaginary = before * Math.sin(angle)
      out[index + 2] = Math.log10(Math.sqrt(real * real + imaginary * imaginary) / (windowSum / 2) + 1e-9)

      if (out[index + 2]! > out[out.length - 1]!) {
        out[out.length - 2] = index + 1
        out[out.length - 1] = out[index + 2]!
      }
    }

    return out
  }

  const look = (at: number): WildReason | undefined => {
    const now = history[at]!

    if (now[0]! <= quiet) {
      steady = undefined

      return
    }

    if (!steady || !steadyAlike(now, steady)) {
      steady = now
      steadyFrom = at
    }

    if ((at - steadyFrom + 1) * HOP > STEADY) return "tone"

    // A steady tone is the other sign, and it waits its four seconds: do not call it a loop meanwhile.
    if ((at - steadyFrom + 1) * HOP > LOOP.shortest) return

    if (tick % LOOK !== 0) return

    const total = at + 1
    const shortest = LOOP.shortest / HOP
    const longest = Math.min(LOOP.longest / HOP, total / LOOP.least)

    // Half frames too: a loop's period need not land on a whole frame. A place between two stored frames is
    // read as the line between them.
    for (let stretch = shortest; stretch <= longest; stretch += 0.5) {
      // A loop has to land on its own start; this one test lets most stretches go without a closer look.
      if (!alikeAt(now, history, at - stretch)) continue

      const blocks = Math.max(LOOP.least, Math.ceil(LOOP.span / (stretch * HOP)))
      const last = (blocks - 1) * stretch
      const block = Math.round(stretch)

      if (total < Math.ceil(last) + block) continue

      let loud = 0

      for (let index = 0; index < block; index++) if (history[at - index]![0]! > quiet) loud++

      // A click in a quiet room is not a loop of sound.
      if (loud < block * 0.25) continue

      let matched = 0

      for (let step = 1; step < blocks; step++) {
        const back = step * stretch

        for (let index = 0; index < block; index++) {
          if (alikeAt(history[at - index]!, history, at - index - back)) matched++
        }
      }

      if (matched >= Math.ceil((blocks - 1) * block * 0.9)) return "repeat"
    }

    return
  }

  return {
    feed(piece: WildPiece): WildVerdict {
      if (verdict) return verdict

      if (piece.sampleRate !== rate) {
        configure(piece.sampleRate)
        held = new Float64Array(0)
        history = []
        tick = 0
        steady = undefined
        steadyFrom = 0
      }

      const samples = new Int16Array(piece.samples.buffer, piece.samples.byteOffset, piece.samples.byteLength >> 1)
      let at = 0

      while (at < samples.length) {
        const take = Math.min(frame - held.length, samples.length - at)
        const next = new Float64Array(held.length + take)

        next.set(held)

        for (let index = 0; index < take; index++) next[held.length + index] = samples[at + index]! / 32768

        held = next
        at += take

        if (held.length < frame) break

        const now = features(held)
        held = held.slice(hop)
        history.push(now)
        tick++

        if (history.length > Math.ceil(HISTORY / HOP)) {
          history.shift()
          steadyFrom = Math.max(0, steadyFrom - 1)
        }

        if (now[0]! > quiet) heard += hop / rate

        if (heard > budget) return (verdict = { state: "wild", reason: "long" })

        const why = look(history.length - 1)

        if (why) return (verdict = { state: "wild", reason: why })
      }

      return { state: "fine" }
    },
  }
}

/** The same, for a place between two stored frames: the line between them stands for the sound in between. */
function alikeAt(left: Float64Array, history: Float64Array[], at: number) {
  const base = Math.floor(at)
  const right = history[base]

  if (!right) return false

  const frac = at - base
  const next = frac ? history[base + 1] : undefined

  const value = (index: number) =>
    next ? right[index]! * (1 - frac) + next[index]! * frac : right[index]!

  if (Math.abs(left[0]! - value(0)) > NEAR.loud) return false

  if (Math.abs(left[1]! - value(1)) > Math.max(20, left[1]! * 0.2)) return false

  for (let index = 2; index < left.length - 2; index++)
    if (Math.abs(left[index]! - value(index)) > NEAR.band) return false

  return true
}

/**
 * A steady tone keeps its loudness, its pitch, its strongest band and that band's level, even when the weak bands
 * wander. A held note that drifts is not steady: the voice is still speaking.
 */
function steadyAlike(left: Float64Array, right: Float64Array) {
  return (
    Math.abs(left[0]! - right[0]!) <= TONE.loud &&
    Math.abs(left[1]! - right[1]!) <= Math.max(20, left[1]! * 0.25) &&
    left[left.length - 2] === right[right.length - 2] &&
    Math.abs(left[left.length - 1]! - right[right.length - 1]!) <= TONE.band
  )
}

/**
 * How long the text can take at a generous slowest speed. Signs that are spoken one by one (digits, sums, addresses,
 * a run of capital letters) count for more, and a language that does not put spaces between words counts by its
 * characters.
 */
export function secondsFor(text: string) {
  const characters = [...text]
  let units = 0

  for (const [at, character] of characters.entries()) {
    if (/\s/u.test(character)) {
      units += 0.5
      continue
    }

    if (BY_CHARACTER.test(character)) {
      units += 3
      continue
    }

    if (/\p{Nd}/u.test(character)) {
      units += 3
      continue
    }

    if (/\p{L}/u.test(character)) {
      units += upper(character) ? (upper(characters[at - 1] ?? "") || upper(characters[at + 1] ?? "") ? 3 : 2) : 1
      continue
    }

    units += PUNCTUATION.test(character) ? 1 : 2.5
  }

  return units / SPEECH.units + SPEECH.pad
}

/** A letter with a case that is upper. */
const upper = (character: string) => character !== character.toLowerCase() && character === character.toUpperCase()

/** Languages that do not put spaces between words: each character is a word of its own for the ear. */
const BY_CHARACTER =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}]/u

/** Punctuation is a pause, not a word: it costs less than a sign that is read aloud. */
const PUNCTUATION = /[.,;:!?'"’‘“”()\[\]{}<>…—–-]/u
