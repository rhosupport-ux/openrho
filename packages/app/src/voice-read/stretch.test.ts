import { expect, test } from "bun:test"
import { createStretch } from "./stretch"

const RATE = 24_000

const tone = (seconds: number, hertz: number) =>
  Float32Array.from({ length: seconds * RATE }, (_, index) => 0.5 * Math.sin((2 * Math.PI * hertz * index) / RATE))

/** Times it goes up through zero: the pitch, whatever the length. */
const waves = (samples: Float32Array) =>
  samples.reduce((count, value, index) => (index && samples[index - 1]! < 0 && value >= 0 ? count + 1 : count), 0)

const through = (samples: Float32Array, rate: number, piece: number) => {
  const stretch = createStretch(rate, RATE)
  const out: number[] = []

  for (let at = 0; at < samples.length; at += piece) out.push(...stretch.push(samples.slice(at, at + piece)))
  out.push(...stretch.end())

  return Float32Array.from(out)
}

for (const rate of [1.25, 1.5, 2])
  test(`${rate} times as fast takes that much less time at the same pitch`, () => {
    const out = through(tone(3, 200), rate, 5000)

    expect(Math.abs(out.length / RATE - 3 / rate)).toBeLessThan(0.06)
    expect(Math.abs(waves(out) / (out.length / RATE) - 200)).toBeLessThan(6)
    // No holes and no doubling where the slices meet.
    const middle = out.slice(RATE * 0.2, out.length - RATE * 0.2)
    expect(Math.max(...middle)).toBeLessThan(0.56)
  })

test("the size of the pieces it comes in does not change what is heard", () => {
  const samples = tone(1, 180)

  expect(through(samples, 1.5, 700)).toEqual(through(samples, 1.5, 24_000))
})
