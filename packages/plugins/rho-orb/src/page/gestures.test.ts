import { expect, test } from "bun:test"
import type { OrbGesture } from "../shared"
import { createOrbGestures } from "./gestures"

function run() {
  const sent: OrbGesture[] = []

  return { sent, gestures: createOrbGestures((gesture) => sent.push(gesture)) }
}

const types = (sent: OrbGesture[]) => sent.map((gesture) => gesture.type)

test("one press talks, two open the chat and do not talk", async () => {
  const one = run()
  one.gestures.down({ x: 0, y: 0, at: 0 })
  one.gestures.move({ x: 2, y: 2, at: 5 })
  one.gestures.up(10)
  expect(types(one.sent)).toEqual(["grab"])
  await Bun.sleep(280)
  expect(types(one.sent)).toEqual(["grab", "talk"])

  const two = run()
  two.gestures.down({ x: 0, y: 0, at: 0 })
  two.gestures.up(10)
  two.gestures.down({ x: 0, y: 0, at: 90 })
  two.gestures.up(100)
  await Bun.sleep(280)
  expect(types(two.sent)).toEqual(["grab", "grab", "open"])
})

test("a drag moves it and never talks; only a moving release throws it", async () => {
  const thrown = run()
  thrown.gestures.down({ x: 0, y: 0, at: 0 })
  thrown.gestures.move({ x: 50, y: 0, at: 50 })
  thrown.gestures.move({ x: 100, y: 0, at: 100 })
  thrown.gestures.up(105)
  expect(thrown.sent.at(-3)).toEqual({ type: "drag", dx: 100, dy: 0 })
  expect(thrown.sent.at(-2)).toEqual({ type: "drop" })
  expect(thrown.sent.at(-1)).toEqual({ type: "throw", vx: 1000, vy: 0 })

  const placed = run()
  placed.gestures.down({ x: 0, y: 0, at: 0 })
  placed.gestures.move({ x: 100, y: 0, at: 100 })
  placed.gestures.up(900)
  await Bun.sleep(280)
  expect(types(placed.sent)).toEqual(["grab", "drag", "drop"])
})

test("where a double press means nothing more, a press opens at once", () => {
  const sent: OrbGesture[] = []
  const gestures = createOrbGestures((gesture) => sent.push(gesture), { double: false })
  gestures.down({ x: 0, y: 0, at: 0 })
  gestures.up(10)
  expect(types(sent)).toEqual(["grab", "open"])
})
