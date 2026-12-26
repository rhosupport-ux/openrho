import { expect, test } from "bun:test"
import { ClaudeSystemPrompt } from "../../../../src/plugin/provider/claude-agent/language-model/system-prompt"

const OURS = ["# When something is missing", "# RHOBEAR", "# Stay current", "# Safety"]
const ours = (text: string) => text.split("\n").filter((line) => OURS.includes(line))

test("Claude Code keeps its own prompt and gets our four sections added to it, once", () => {
  const sent = ClaudeSystemPrompt.make("", "Project instructions")

  expect(sent.preset).toBe("claude_code")
  expect(ours(sent.append)).toEqual(OURS)
  expect(sent.append).toContain("You are Rho, the AI in OpenRho, an open coding harness made by RHOBEAR.")
  expect(sent.append).toContain("Never say that code works or tests passed unless you saw it")
  expect(sent.append).toEndWith("Project instructions")
})

test("an agent with words of its own, such as Chat, gets those and not ours for Code", () => {
  expect(ours(ClaudeSystemPrompt.make("You are Rho").append)).toEqual([])
})
