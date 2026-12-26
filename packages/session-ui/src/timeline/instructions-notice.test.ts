import { expect, test } from "bun:test"
import { ownInstructions } from "./instructions-notice"

test("only what a person wrote themselves is worth a line in the chat", () => {
  expect(ownInstructions(["core/instructions"])).toBe(true)
  expect(ownInstructions(["core/codemode", "plugin/their-own"])).toBe(true)
  expect(ownInstructions(["core/codemode", "core/mcp-guidance"])).toBe(false)
  // Every hour a chat is told what time it is.
  expect(ownInstructions(["rho/chat-have"])).toBe(false)
  // What the app itself gives the side chat of a talk.
  expect(ownInstructions(["api/openrho.call.side"])).toBe(false)
  expect(ownInstructions(["api/their-own"])).toBe(true)
})
