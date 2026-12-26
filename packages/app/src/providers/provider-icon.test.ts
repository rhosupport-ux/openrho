import { describe, expect, test } from "bun:test"
import { iconNames } from "@openrho/ui/icons/provider"
import { providerIconID, providerMarks } from "./provider-icon"

// The makers whose files we have (marks/SOURCES.md). Anthropic stays a letter until its yes (L0, 24 Dec).
test("the app carries only the marks on the list", () => {
  expect([...providerMarks.keys()].toSorted()).toEqual([
    "deepseek",
    "huggingface",
    "lmstudio",
    "openai",
    "openrouter",
    "rhobear",
  ])
  // The drawn set for small places; "synthetic" is nobody's.
  expect([...iconNames].toSorted()).toEqual(["openai", "synthetic"])
})

describe("providerIconID", () => {
  test.each([
    { name: "the provider ID", provider: { id: "openai" }, expected: "openai" },
    { name: "the canonical provider", provider: { id: "my-gpt", canonical: "openai" }, expected: "openai" },
    {
      name: "the canonical provider without -token-plan",
      provider: { id: "x", canonical: "deepseek-token-plan" },
      expected: "deepseek",
    },
    { name: "the provider ID without console-", provider: { id: "console-openai" }, expected: "openai" },
    { name: "nothing for synthetic", provider: { id: "synthetic" }, expected: undefined },
    { name: "nothing for a maker who has not said yes", provider: { id: "anthropic" }, expected: undefined },
  ])("resolves $name", ({ provider, expected }) => {
    expect(providerIconID(provider)).toBe(expected)
  })

  test("prefers a model's vendor prefix over the provider", () => {
    expect(providerIconID({ id: "openrouter" }, "deepseek/deepseek-v4")).toBe("deepseek")
    expect(providerIconID({ id: "openrouter" }, "mistralai/devstral")).toBeUndefined()
    expect(providerIconID({ id: "openrouter" }, "z-ai/glm-5")).toBeUndefined()
    expect(providerIconID({ id: "openrouter" }, "openai/gpt-5")).toBe("openai")
    expect(providerIconID({ id: "openrouter" }, "openai/gpt-oss-120b")).toBeUndefined()
  })

  // Another maker's model never stands under the gateway's mark.
  test("shows nothing for a vendor without a mark, not the gateway's", () => {
    expect(providerIconID({ id: "openrouter" }, "anthropic/claude-opus-4")).toBeUndefined()
  })
})
