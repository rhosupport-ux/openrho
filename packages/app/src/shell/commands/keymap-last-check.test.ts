import { expect, test } from "bun:test"
import { matchKeybind, parseKeybind } from "./command"

test("Ctrl+Shift+. matches although Shift turns the period into >", () => {
  const event = new KeyboardEvent("keydown", { key: ">", code: "Period", ctrlKey: true, shiftKey: true })

  expect(matchKeybind(parseKeybind("shift+ctrl+."), event)).toBe(true)
})
