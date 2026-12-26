import { expect, test } from "bun:test"
import { goDoes, stopBeside } from "./go-does"

test("a file alone is sent; only an empty box starts a talk", () => {
  expect(goDoes(false, true, true)).toBe("send")
  expect(goDoes(false, false, true)).toBe("talk")
  expect(goDoes(false, false, false)).toBe("send")
})

test("while the chat works the empty box still starts a talk, words are sent, and nothing is stopped by it", () => {
  expect(goDoes(true, false, true)).toBe("talk")
  expect(goDoes(true, true, true)).toBe("send")
})

test("where nobody can talk the one button stops, as it did", () => {
  expect(goDoes(true, false, false)).toBe("stop")
})

test("while the chat works Stop is always there once: beside the wave, beside Send, or as the round button itself", () => {
  expect(stopBeside(true, false, true)).toBe(true)
  expect(stopBeside(true, true, true)).toBe(true)
  expect(stopBeside(true, true, false)).toBe(true)
  expect(stopBeside(true, false, false)).toBe(false)
  expect(stopBeside(false, false, true)).toBe(false)
  expect(stopBeside(false, true, true)).toBe(false)
})
