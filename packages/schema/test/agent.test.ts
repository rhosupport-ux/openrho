import { expect, test } from "bun:test"
import { Schema } from "effect"
import { Agent } from "../src/agent.js"

test("Agent.Color preserves configured colors at the public boundary", () => {
  const encode = Schema.encodeSync(Agent.Color)

  expect(encode("info")).toBe("info")
  expect(encode("custom-color")).toBe("custom-color")
})

test("Agent.Voice accepts a voice name or an explicit engine", () => {
  const decode = Schema.decodeUnknownSync(Agent.Voice)

  expect(decode("rho-june")).toBe("rho-june")
  expect(decode({ engine: "pocket", name: "alba" })).toEqual({ engine: "pocket", name: "alba" })
})
