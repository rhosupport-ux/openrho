import { expect, test } from "bun:test"
import { priceOf, wouldHaveCost } from "./cost"

const tokens = (input: number, output: number, reasoning: number, read: number, write: number) => ({
  input,
  output,
  reasoning,
  cache: { read, write },
})

const price = { input: 1.5, output: 3, cache: { read: 0.15, write: 0.3 } }

test("what the tokens of a chat would have cost at a price for a million", () => {
  // 1M in at $1.50, 600k out (output and reasoning) at $3, 2M read at $0.15, 1M written at $0.30.
  expect(wouldHaveCost(tokens(1_000_000, 500_000, 100_000, 2_000_000, 1_000_000), price)).toBeCloseTo(
    1.5 + 1.8 + 0.3 + 0.3,
  )
})

test("a model without a price leaves it not known, never zero", () => {
  expect(wouldHaveCost(tokens(10, 10, 0, 0, 0), undefined)).toBeUndefined()
})

test("a price of nothing is a price", () => {
  expect(wouldHaveCost(tokens(10, 10, 0, 0, 0), { input: 0, output: 0, cache: { read: 0, write: 0 } })).toBe(0)
})

test("the price of a model is our own where we serve it, and never a zero the catalog filled in", () => {
  const model = (providerID: string, id: string, input: number, output: number) => ({
    providerID,
    id,
    cost: [{ input, output, cache: { read: 0, write: 0 } }],
  })

  const ours = model("rhobear", "openai/gpt-5.2", 2, 8)
  const plan = model("chatgpt", "gpt-5.2", 0, 0)

  // The plan's own entry has no price; ours for the same model has one.
  expect(priceOf([plan, ours], { providerID: "chatgpt", id: "gpt-5.2" })).toEqual({
    input: 2,
    output: 8,
    cache: { read: 0, write: 0 },
  })
  // With nobody serving it, its own list price stands.
  expect(priceOf([model("openrouter", "acme/thing", 1, 2)], { providerID: "openrouter", id: "acme/thing" })).toEqual({
    input: 1,
    output: 2,
    cache: { read: 0, write: 0 },
  })
  // No price anywhere is not known.
  expect(priceOf([plan], { providerID: "chatgpt", id: "gpt-5.2" })).toBeUndefined()
  expect(priceOf([], { providerID: "chatgpt", id: "gpt-5.2" })).toBeUndefined()
})
