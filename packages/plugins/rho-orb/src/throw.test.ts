import { expect, test } from "bun:test"
import { createThrow, keepInside } from "./throw"

const area = { x: 0, y: 0, width: 1000, height: 800 }

test("a thrown orb stays on the screen and comes back to rest where it was let go", () => {
  const step = createThrow({ x: 800, y: 300 }, { x: 4000, y: -3000 }, area, 136)
  const path = Array.from({ length: 600 }, () => step(1 / 60))
  expect(path.every(({ x, y }) => x >= 0 && x <= 864 && y >= 0 && y <= 664)).toBe(true)
  // It reached the edge; the exact turn falls between two frames.
  expect(Math.max(...path.map(({ x }) => x))).toBeGreaterThan(840)
  expect(path.at(-1)).toEqual({ x: 800, y: 300, done: true })
})

test("an orb saved on a screen that is gone comes back into view", () => {
  expect(keepInside({ x: 2500, y: -90 }, area, 136)).toEqual({ x: 864, y: 0 })
})
