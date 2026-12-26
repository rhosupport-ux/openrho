import { expect, test } from "bun:test"
import { until } from "./until"

test("an engine that is not there yet is asked for again, and a failed look is not the end", async () => {
  let asked = 0
  const found = await until(async () => {
    asked++
    if (asked === 1) throw new Error("not yet")
    return asked === 3 ? "engine" : undefined
  }, 1)
  expect(found).toBe("engine")
  expect(asked).toBe(3)
})
