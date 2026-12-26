import { expect, test } from "bun:test"
import { bestLevel, plainSwitch, sortLevels } from "./levels"

test("levels read from off to most", () => {
  expect(sortLevels(["max", "low", "none", "strange", "high"])).toEqual(["none", "low", "high", "max", "strange"])
})

test("a model starts at its maker's level, else high, else on", () => {
  expect(bestLevel(["low", "high", "max"], "max")).toBe("max")
  expect(bestLevel(["low", "high", "max"], "gone")).toBe("high")
  expect(bestLevel(["none", "on"])).toBe("on")
  expect(bestLevel(["low", "medium"])).toBeUndefined()
  expect(plainSwitch(["none", "on"])).toBe(true)
})
