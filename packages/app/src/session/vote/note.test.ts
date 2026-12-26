import { expect, test } from "bun:test"
import { noteText } from "./note"

test("a note carries the reason, and the answer only when it was ticked", () => {
  expect(noteText({ reason: " It is four. " })).toBe("It is four.")
  expect(noteText({ reason: "It is four.", answer: "Five." })).toBe("It is four.\n\nThe answer:\nFive.")
  expect(noteText({ reason: "  " })).toBe("")
})
