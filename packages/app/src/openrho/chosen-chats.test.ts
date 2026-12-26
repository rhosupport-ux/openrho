import { expect, test } from "bun:test"
import { choose, NONE } from "./chosen-chats"

const list = ["a", "b", "c", "d", "e"]

test("a click chooses and a second one lets go", () => {
  const one = choose(NONE, list, "b")
  expect([...one.keys]).toEqual(["b"])
  expect(choose(one, list, "b").keys.size).toBe(0)
})

test("Shift takes everything between, upwards too, and keeps the rest", () => {
  const first = choose(choose(NONE, list, "a"), list, "e")
  expect([...choose(first, list, "c", true).keys].sort()).toEqual(["a", "c", "d", "e"])
})

test("Shift without a first click, or from a chat that is gone, chooses one", () => {
  expect([...choose(NONE, list, "c", true).keys]).toEqual(["c"])
  expect([...choose({ keys: new Set(), from: "gone" }, list, "c", true).keys]).toEqual(["c"])
})
