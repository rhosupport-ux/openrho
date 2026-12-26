import { expect, test } from "bun:test"
import { RhoChat } from "@openrho/core/rho/chat"
import { estimateTokens } from "@openrho/core/session/context-usage-classify"
import { SessionSystemPrompt } from "@openrho/core/session/system-prompt"

test("renders the default system prompt instructions", () => {
  const prompt = SessionSystemPrompt.make(["edit", "read", "shell"])
  expect(prompt).not.toContain("${OPENRHO_TOOL_GUIDANCE}")
  expect(prompt).toContain("Use the edit tool for targeted changes to existing text files")
})

test("our words for Code, with every tool's guidance, and for Chat each stay under 1,450 tokens", () => {
  expect(estimateTokens(SessionSystemPrompt.make(["edit", "shell", "write"]).length)).toBeLessThan(1_450)
  expect(estimateTokens(RhoChat.PROMPT.length)).toBeLessThan(1_450)
})

// rhobear.ai/llms.txt says what is there: these are not, or not as said.
test("neither Code nor Chat lists a tool that is not there", () => {
  for (const words of [SessionSystemPrompt.make([]), RhoChat.PROMPT]) {
    expect(words).not.toContain("Reviews (code)")
    expect(words).not.toContain("Make It 3D")
    expect(words).not.toContain("answers a business's phone")
  }
})

test("Code and Chat carry the final words on introductions and made-up weapons", () => {
  for (const words of [SessionSystemPrompt.make(["edit", "shell", "write"]), RhoChat.PROMPT]) {
    expect(words).toContain("Don't introduce yourself")
    expect(words).toContain("Made-up weapons in games, films and stories are fine")
  }
})

test("our whole prompt for Code still opens with who the model is", () => {
  expect(SessionSystemPrompt.make([])).toStartWith("You are Rho, the AI in OpenRho")
})
