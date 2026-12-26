import { expect, test } from "bun:test"
import { group, ORB, REACH } from "./group"

const screen = { x: 0, y: 0, width: 1280, height: 800 }
const bar = { width: 440, height: 100 }

test("the bar opens to the right of the orb, which stands at its left end on the same floor", () => {
  const at = group({ x: 100, y: 600 }, screen, bar)

  expect(at.bar).toEqual({ x: 100 + REACH, y: 600 + ORB - 100, width: 440, height: 100 })
  expect(at.orb).toEqual({ x: 100, y: 600 })
})

test("an orb at the right edge moves over so the bar fits and it is still at the left end", () => {
  const at = group({ x: 1150, y: 660 }, screen, bar)

  expect(at.bar.x).toBe(1280 - 440)
  expect(at.orb.x).toBe(1280 - 440 - REACH)
})

test("a tall chat near the top stays on the screen and the orb stays at its floor", () => {
  const at = group({ x: 100, y: 0 }, screen, { width: 440, height: 560 })

  expect(at.bar.y).toBe(0)
  expect(at.orb.y).toBe(560 - ORB)
})
