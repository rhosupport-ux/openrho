import { expect, test } from "bun:test"
import { stillArriving } from "./still-arriving"

const none = { ready: true, elsewhere: false, signedIn: false, ours: false, any: false }

test("another computer with an empty list has just started: its models are on their way", () => {
  expect(stillArriving({ ...none, elsewhere: true })).toBe(true)
  expect(stillArriving({ ...none, elsewhere: true, any: true })).toBe(false)
})

test("a list that was never read says nothing yet", () => {
  expect(stillArriving({ ...none, elsewhere: true, ready: false })).toBe(false)
})

test("on this computer only a signed-in account waits for our models", () => {
  expect(stillArriving(none)).toBe(false)
  expect(stillArriving({ ...none, signedIn: true })).toBe(true)
  expect(stillArriving({ ...none, signedIn: true, any: true })).toBe(true)
  expect(stillArriving({ ...none, signedIn: true, ours: true, any: true })).toBe(false)
})
