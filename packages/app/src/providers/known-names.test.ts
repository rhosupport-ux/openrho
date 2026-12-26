import { expect, test } from "bun:test"
import { knownName } from "./known-names"

test("a name people know, a name somebody gave, and everything else as it is written", () => {
  expect(["openai", "zai-direct", "hetzner", "deepinfra", "kimi-code-direct"].map((id) => knownName(id))).toEqual([
    "OpenAI",
    "Z.ai",
    "Hetzner",
    "DeepInfra",
    "Kimi Code",
  ])
  expect(knownName("openai", "My work account")).toBe("My work account")
  expect(knownName("openai", "openai")).toBe("OpenAI")
  expect(knownName("glimmer-colab", "glimmer-colab")).toBe("glimmer-colab")
  expect(knownName("LLMAPI_API_KEY")).toBe("LLMAPI_API_KEY")
})
