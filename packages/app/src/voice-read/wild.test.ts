import { describe, expect, test } from "bun:test"
import { createWild, secondsFor } from "./wild"

/** The decoded voices: 8 kHz, 16-bit mono, three seconds each, from settings/voice/samples/*.mp3. */
const RATE = 8000

const VOICES = ["alba", "cal", "fantine", "june", "michael", "otis", "rhett", "rowan", "wren"] as const

const voices = new Map<string, Int16Array>()

for (const name of VOICES) {
  const bytes = await Bun.file(new URL(`./voices/${name}.pcm`, import.meta.url)).arrayBuffer()
  voices.set(name, new Int16Array(bytes))
}

const NORMAL = "This is a normal sentence that a person would say out loud without any trouble at all, and it can be a little longer than the voice takes."

/** A piece of sound the way the voice host hands it over. */
function pcm(samples: Float32Array, rate = RATE) {
  const out = new Int16Array(samples.length)

  for (let at = 0; at < samples.length; at++)
    out[at] = Math.max(-32768, Math.min(32767, Math.round(samples[at]! * 32767)))

  return new Uint8Array(out.buffer)
}

function join(parts: readonly Float32Array[], gap = 0, rate = RATE) {
  const rest = Math.round(gap * rate)
  const out = new Float32Array(parts.reduce((sum, part) => sum + part.length, 0) + rest * (parts.length - 1))
  let at = 0

  for (const part of parts) {
    out.set(part, at)
    at += part.length + rest
  }

  return out
}

function floats(samples: Int16Array) {
  return Float32Array.from(samples, (value) => value / 32768)
}

/** Feed the sound in pieces, as a voice does, and say when it first went wild. */
function through(text: string, samples: Float32Array, rate = RATE, piece = 800) {
  const wild = createWild(text)
  const bytes = pcm(samples, rate)
  const step = piece * 2

  for (let at = 0; at < bytes.length; at += step) {
    const verdict = wild.feed({ samples: bytes.subarray(at, Math.min(at + step, bytes.length)), sampleRate: rate })

    if (verdict.state === "wild") return { ...verdict, seconds: at / 2 / rate }
  }

  return { state: "fine" as const }
}

/** The wild answer, or a test failure that says what came instead. */
function wildAnswer(found: ReturnType<typeof through>) {
  if (found.state !== "wild") throw new Error(`expected the sound to be wild, but it was ${found.state}`)

  return found
}

/** Speech-like sound: a voice's harmonics, moving from syllable to syllable, with a breath between. */
function speechLike(seconds: number, seed = 1, rate = RATE) {
  const out = new Float32Array(Math.round(seconds * rate))
  let phase = 0
  let random = seed

  for (let at = 0; at < out.length; at++) {
    const time = at / rate
    const syllable = Math.max(0, Math.sin(2 * Math.PI * 3.1 * time + Math.sin(time * 0.7)))
    const pitch = 150 + 60 * Math.sin(2 * Math.PI * 0.37 * time) + 30 * Math.sin(2 * Math.PI * 1.7 * time)
    const noise = (random = (random * 1664525 + 1013904223) >>> 0) / 2 ** 32 - 0.5

    phase += (2 * Math.PI * pitch) / rate
    out[at] = 0.25 * syllable * (Math.sin(phase) + 0.5 * Math.sin(2 * phase) + 0.25 * Math.sin(3 * phase)) + 0.002 * noise
  }

  return out
}

/** Four laughs, each a little different: what "ha ha ha ha" sounds like, and no loop. */
function laughter(rate = RATE) {
  const parts: Float32Array[] = []

  for (const [index, pitch] of [132, 146, 128, 155].entries()) {
    const length = Math.round((0.38 + index * 0.03) * rate)
    const part = new Float32Array(length)
    let phase = 0

    for (let at = 0; at < length; at++) {
      const time = at / rate
      const envelope = Math.min(1, time / 0.03) * Math.exp(-3.2 * time)
      const noise = Math.sin(2 * Math.PI * 1733 * time) * 0.05

      phase += (2 * Math.PI * pitch * (1 + 0.03 * Math.sin(2 * Math.PI * 5 * time))) / rate
      part[at] = 0.3 * envelope * (Math.sin(phase) + 0.6 * Math.sin(2 * phase) + 0.3 * Math.sin(3 * phase)) + noise * envelope
    }

    parts.push(part)
  }

  return join(parts, 0.06, rate)
}

function siren(seconds: number, period: number, rate = RATE) {
  const out = new Float32Array(Math.round(seconds * rate))
  let phase = 0

  for (let at = 0; at < out.length; at++) {
    const cycle = (at / rate) % period
    const part = cycle / period
    const hertz = 400 + (part < 0.5 ? part * 2 : (1 - part) * 2) * 400

    phase += (2 * Math.PI * hertz) / rate
    out[at] = 0.5 * Math.sin(phase)
  }

  return out
}

function tone(seconds: number, hertz: number, rate = RATE) {
  return Float32Array.from({ length: Math.round(seconds * rate) }, (_, at) =>
    0.4 * Math.sin((2 * Math.PI * hertz * at) / rate),
  )
}

describe("a voice that runs wild", () => {
  test("all nine voices are fine alone and looped twice with a pause", () => {
    for (const name of VOICES) {
      const sound = floats(voices.get(name)!)
      expect([name, through(NORMAL, sound)]).toEqual([name, { state: "fine" }])
      expect([name, through(NORMAL, join([sound, sound], 0.4))]).toEqual([name, { state: "fine" }])
    }
  })

  test("a long number, an address, laughter, a counted list, Chinese and German are fine", () => {
    const cases: [string, string, number][] = [
      ["a long number", "1234567890123456789012345678901234567890", 6],
      ["a web address", "https://www.example.com/a/very/long/path?q=12345", 4],
      ["laughter", "ha ha ha ha", 0],
      ["a counted list", "1. one 2. two 3. three 4. four 5. five 6. six 7. seven 8. eight 9. nine 10. ten", 10],
      ["Chinese", "今天天气很好，我们一起去公园散步吧。", 3],
      ["German", "Donaudampfschifffahrtsgesellschaft und Bundesverfassungsgericht", 4],
    ]

    for (const [index, [name, text, seconds]] of cases.entries()) {
      const sound = name === "laughter" ? laughter() : speechLike(seconds, index + 1)
      expect([name, through(text, sound)]).toEqual([name, { state: "fine" }])
    }
  })

  test("a looped half second is wild within a few seconds", () => {
    const half = floats(voices.get("alba")!).slice(RATE, RATE * 1.5)
    const found = wildAnswer(through("ha", join(Array.from({ length: 6 }, () => half), 0.05)))

    expect(found.reason).toBe("repeat")
    expect(found.seconds).toBeLessThan(3)
  })

  test("a looped second, and a looped two seconds, are wild", () => {
    const voice = floats(voices.get("fantine")!)

    for (const [length, expected] of [
      [1, 5],
      [2, 9],
    ] as const) {
      const stretch = voice.slice(RATE, RATE * (1 + length))
      const found = wildAnswer(through(NORMAL, join(Array.from({ length: 5 }, () => stretch), 0.04)))

      expect([length, found.reason]).toEqual([length, "repeat"])
      expect(found.seconds).toBeLessThan(expected)
    }
  })

  test("a siren is wild within a few seconds", () => {
    const found = wildAnswer(through(NORMAL, siren(6, 1)))

    expect(found.reason).toBe("repeat")
    expect(found.seconds).toBeLessThan(5)
  })

  test("a hum is wild within a few seconds", () => {
    const found = wildAnswer(through(NORMAL, tone(6, 220)))

    expect(found.reason).toBe("tone")
    expect(found.seconds).toBeLessThan(5)
  })

  test("sound four times too long is wild", () => {
    const sound = floats(voices.get("alba")!)
    const found = wildAnswer(through("Hello.", join(Array.from({ length: 4 }, () => sound), 0.1)))

    expect(found.reason).toBe("long")
    expect(found.seconds).toBeLessThan(6)
  })

  test("silence is not wild: it ends quietly", () => {
    expect(through("Hello.", new Float32Array(RATE * 20))).toEqual({ state: "fine" })
  })

  test("the size of the pieces does not change the answer", () => {
    const half = floats(voices.get("fantine")!).slice(RATE * 2, RATE * 2.5)
    const sound = join(Array.from({ length: 6 }, () => half), 0.05)

    const small = through("ha", sound, RATE, 100)
    const large = through("ha", sound, RATE, 8000)

    expect([small.state, small.state === "wild" && small.reason]).toEqual([
      large.state,
      large.state === "wild" && large.reason,
    ])
    expect(wildAnswer(small).seconds).toBeDefined()
  })

  test("the budget is generous for what is spoken one sign at a time", () => {
    expect(secondsFor("1234567890")).toBeGreaterThan(secondsFor("abcdefghij"))
    expect(secondsFor("NASA")).toBeGreaterThan(secondsFor("Nasa"))
    expect(secondsFor("今天")).toBeGreaterThan(secondsFor("ab"))
  })

  test("60 seconds of sound costs little", () => {
    const sound = speechLike(60, 7)
    const began = performance.now()
    const found = through(NORMAL, sound, RATE, 800)
    const took = performance.now() - began

    console.log(`60 s of sound took ${took.toFixed(1)} ms`)
    expect(found).toEqual({ state: "fine" })
    expect(took).toBeLessThan(1000)
  })
})
