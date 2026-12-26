import { expect, test } from "bun:test"
import { beside } from "./beside"

const screen = { x: 0, y: 0, width: 1440, height: 900 }

const bubble = { width: 320, height: 110 }

const orb = (x: number, y: number) => ({ x, y, width: 136, height: 136 })

test("the bubble stands on the side with more room, level with the orb", () => {
  expect(beside(orb(1276, 400), bubble, screen)).toEqual({ side: "left", x: 956, y: 413 })
  expect(beside(orb(20, 400), bubble, screen)).toEqual({ side: "right", x: 156, y: 413 })
})

test("it never leaves the screen the orb is on, also a second one to the left", () => {
  expect(beside(orb(1276, 764), { width: 320, height: 200 }, screen).y).toBe(700)
  expect(beside(orb(1276, 0), { width: 320, height: 200 }, screen).y).toBe(0)
  expect(beside(orb(-1400, 10), bubble, { x: -1440, y: 0, width: 1440, height: 900 })).toMatchObject({ side: "right", x: -1264 })
})
