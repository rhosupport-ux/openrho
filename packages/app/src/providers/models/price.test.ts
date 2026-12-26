import { expect, test } from "bun:test"
import { modelPrice } from "./price"

test("a model's price per 1M tokens, and nothing where the catalog has none", () => {
  expect(modelPrice({ input: 0.5, output: 1.5 })).toEqual({ input: "$0.50", output: "$1.50" })
  expect(modelPrice({ input: 0.075, output: 0.3 })).toEqual({ input: "$0.075", output: "$0.30" })
  expect(modelPrice({ input: 0, output: 0 })).toBeUndefined()
  expect(modelPrice(undefined)).toBeUndefined()
})
