import { expect, test } from "bun:test"
import { seat } from "./seat"

const screen = { x: 0, y: 0, width: 1920, height: 1040 }

test("a new orb sits at the bottom right, off the edge", () => {
  expect(seat(undefined, screen, 120)).toEqual({ x: 1776, y: 896 })
})

test("it comes back where it was left", () => {
  expect(seat({ x: 40, y: 60 }, screen, 120)).toEqual({ x: 40, y: 60 })
})

test("a place off today's screen is brought inside", () => {
  expect(seat({ x: 3000, y: -50 }, screen, 120)).toEqual({ x: 1800, y: 0 })
})

test("a saved file that is not a place is ignored", () => {
  expect(seat({ x: "1", y: null }, screen, 120)).toEqual({ x: 1776, y: 896 })
})
