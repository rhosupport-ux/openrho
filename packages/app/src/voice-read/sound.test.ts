import { describe, expect, test } from "bun:test"
import { at24k, joined, loudest, MAX_SECONDS, mono, RATE, seconds, wavBytes } from "./sound"

const ramp = (length: number) => Float32Array.from({ length }, (_, at) => at / length)

describe("the sound a voice is made from", () => {
  test("two channels become one, and one is left as it is", () => {
    const left = Float32Array.from([1, -1, 0.5])
    const right = Float32Array.from([0, 1, -0.5])

    expect(Array.from(mono([left, right]))).toEqual([0.5, 0, 0])
    expect(mono([left])).toBe(left)
  })

  test("any rate becomes 24 kHz and keeps its length in time", () => {
    expect(at24k(new Float32Array(48_000), 48_000).length).toBe(24_000)
    expect(at24k(new Float32Array(44_100), 44_100).length).toBe(24_000)
    expect(at24k(new Float32Array(16_000), 16_000).length).toBe(24_000)
    expect(at24k(new Float32Array(24_000), 24_000).length).toBe(24_000)
  })

  test("a steady sound stays steady at its own level, whichever way the rate goes", () => {
    const loud = (rate: number) =>
      at24k(
        Float32Array.from({ length: rate }, () => 0.25),
        rate,
      )

    for (const rate of [16_000, 44_100, 48_000]) {
      expect(loud(rate).every((value) => Math.abs(value - 0.25) < 1e-6)).toBe(true)
    }
  })

  test("a ramp keeps its shape", () => {
    const half = at24k(ramp(48_000), 48_000)

    expect(half[0]).toBeLessThan(0.001)
    expect(half.at(-1)!).toBeGreaterThan(0.99)
    // Every step up: nothing is read backwards or repeated.
    expect(half.every((value, at) => at === 0 || value > half[at - 1]!)).toBe(true)
  })

  test("24 kHz mono 16-bit WAV: the header a reader needs, and the samples as they are", () => {
    const file = wavBytes(Float32Array.from([0, 0.5, -0.5, 2, -2]))
    const view = new DataView(file.buffer, file.byteOffset, file.byteLength)
    const word = (at: number) => String.fromCharCode(...file.slice(at, at + 4))

    expect(word(0)).toBe("RIFF")
    expect(view.getUint32(4, true)).toBe(36 + 10)
    expect(word(8)).toBe("WAVE")
    expect(word(12)).toBe("fmt ")
    expect(view.getUint32(16, true)).toBe(16)
    expect(view.getUint16(20, true)).toBe(1)
    expect(view.getUint16(22, true)).toBe(1)
    expect(view.getUint32(24, true)).toBe(RATE)
    expect(view.getUint32(28, true)).toBe(RATE * 2)
    expect(view.getUint16(32, true)).toBe(2)
    expect(view.getUint16(34, true)).toBe(16)
    expect(word(36)).toBe("data")
    expect(view.getUint32(40, true)).toBe(10)
    expect([0, 1, 2, 3, 4].map((at) => view.getInt16(44 + at * 2, true))).toEqual([0, 16383, -16383, 32767, -32767])
    expect(file.length).toBe(54)
  })

  test("a whole number of seconds, and how loud the loudest part is", () => {
    expect(seconds(new Float32Array(RATE * 2))).toBe(2)
    expect(seconds(new Float32Array(RATE / 2))).toBe(0.5)
    expect(loudest(Float32Array.from([0, 0.2, -0.5]))).toBe(0.5)
    expect(loudest(new Float32Array(10))).toBe(0)
  })
})

test("a recording that stopped itself at the limit is not over it", () => {
  const piece = new Int16Array(RATE / 10 + 7).fill(16_384)
  const sound = joined(Array.from({ length: 301 }, () => piece))

  expect(seconds(sound)).toBe(MAX_SECONDS)
  expect(sound[0]).toBe(0.5)
})
