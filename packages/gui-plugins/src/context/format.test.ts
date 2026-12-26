import { expect, test } from "bun:test"
import { createSessionContextFormatter } from "./format"

test("a cost is what was spent, never a zero nobody counted", () => {
  const { cost } = createSessionContextFormatter("en")
  expect(cost(0)).toBeUndefined()
  expect(cost(0.0004)).toBe("<$0.01")
  expect(cost(0.005)).toBe("$0.01")
  expect(cost(1.239)).toBe("$1.24")
})
