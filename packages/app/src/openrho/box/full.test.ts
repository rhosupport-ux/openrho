import { expect, test } from "bun:test"
import type { SessionMessageInfo } from "@openrho/client/promise"
import { shares } from "./full"

const messages = [
  { type: "user", text: "x".repeat(400), files: [{ mime: "image/png" }] },
  {
    type: "assistant",
    content: [
      { type: "text", text: "y".repeat(400) },
      {
        type: "tool",
        name: "read",
        state: { status: "completed", input: {}, content: [{ type: "text", text: "z".repeat(4000) }] },
      },
    ],
  },
] as unknown as SessionMessageInfo[]

test("the parts of a chat add up to what the engine counted", () => {
  const parts = shares(messages, 10_000)

  expect(Object.values(parts).reduce((sum, part) => sum + part, 0)).toBeCloseTo(10_000)
  expect(parts.said).toBe(200)
  expect(parts.pictures).toBe(1000)
  expect(parts.files).toBeGreaterThan(1000)
})

test("a rough measure never says more than the whole", () => {
  const parts = shares(messages, 500)

  expect(Object.values(parts).reduce((sum, part) => sum + part, 0)).toBeCloseTo(500)
})
