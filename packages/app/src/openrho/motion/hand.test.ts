import { expect, test } from "bun:test"
import { AT_REST, stepHand } from "./hand"

const run = (start: typeof AT_REST, over: boolean, seconds: number) => {
  const seen = [start]
  for (let i = 0; i < seconds * 60; i++) seen.push(stepHand(seen[seen.length - 1]!, over, 1 / 60))
  return seen
}

test("under the hand it goes a little past and settles", () => {
  const seen = run(AT_REST, true, 1.5)

  expect(Math.max(...seen.map((s) => s.value))).toBeGreaterThan(1.01)
  expect(seen.at(-1)).toEqual({ value: 1, speed: 0 })
})

test("left suddenly it carries on from where it is, dips once and settles", () => {
  const half = run(AT_REST, true, 0.1).at(-1)!
  const next = stepHand(half, false, 1 / 60)

  // Still rising for a moment: the motion is not cut and started again.
  expect(half.speed).toBeGreaterThan(0)
  expect(next.value).toBeGreaterThan(half.value)
  const seen = run(half, false, 1.5)
  expect(Math.min(...seen.map((s) => s.value))).toBeLessThan(0)
  expect(seen.at(-1)).toEqual(AT_REST)
})

test("a long gap between frames does not throw it off", () => {
  expect(Math.abs(stepHand(AT_REST, true, 30).value)).toBeLessThan(2)
})
