import { describe, expect, test } from "bun:test"
import { runsHere } from "./local-providers"

describe("a model on this computer", () => {
  test.each([
    ["ollama", "qwen3:8b"],
    ["lmstudio", "llama-3.1-8b"],
    // OpenRho's own runner: a private message may go to it, as to the other two.
    ["openrho", "maker.Tiny.Q4_K_M"],
  ])("counts %s's %s", (providerID, modelID) => expect(runsHere(providerID, modelID)).toBe(true))

  test.each([
    ["ollama", "gpt-oss:120b-cloud"],
    ["ollama", "deepseek-v3.1:671b-cloud"],
    ["ollama", "qwen3:480b:cloud"],
    ["openai", "gpt-5"],
  ])("does not count %s's %s", (providerID, modelID) => expect(runsHere(providerID, modelID)).toBe(false))
})
