import { expect, test } from "bun:test"
import { readGesture } from "./gesture"

test("only the orb's own gestures are read", () => {
  expect(readGesture({ type: "talk" })).toEqual({ type: "talk" })
  expect(readGesture({ type: "drag", dx: 3, dy: -4 })).toEqual({ type: "drag", dx: 3, dy: -4 })

  const strange = [null, "talk", {}, { type: "listen" }, { type: "drag" }, { type: "throw", vx: "fast", vy: 1 }]
  expect(strange.map(readGesture)).toEqual(strange.map(() => undefined))
})
