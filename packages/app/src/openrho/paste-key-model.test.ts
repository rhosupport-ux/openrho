import { describe, expect, test } from "bun:test"
import type { IntegrationInfo, ModelListOutput } from "@opencode/client/promise"
import { keyProvider, pasteable, trialModels } from "./paste-key-model"

const model = (id: string, input: number, more: object = {}) =>
  // SAFETY: only the fields trialModels reads.
  ({
    id,
    enabled: true,
    status: "active",
    capabilities: { input: ["text"], output: ["text"], tools: true },
    cost: [{ input, output: input, cache: { read: 0, write: 0 } }],
    time: { released: 1 },
    ...more,
  }) as unknown as ModelListOutput["data"][number]

describe("a pasted key", () => {
  // Synthetic values in each provider's shape.
  test.each([
    ["sk-ant-api03-synthetic", "anthropic"],
    ["  sk-or-v1-synthetic\n", "openrouter"],
    ["sk-proj-synthetic", "openai"],
    [`AIza${"x".repeat(35)}`, "google"],
    ["gsk_synthetic", "groq"],
    ["cpk_synthetic", "chutes"],
    ["sk-0123456789abcdef", undefined],
    ["anything else", undefined],
    ["", undefined],
  ])("%s", (key, provider) => {
    expect(keyProvider(key)).toBe(provider)
  })

  test("offers only the providers one key is enough for, the popular ones first", () => {
    const row = (id: string, methods: IntegrationInfo["methods"], metadata?: Record<string, unknown>) => ({
      id,
      name: id,
      methods,
      connections: [],
      metadata,
    })
    expect(
      pasteable([
        row("zebra", [{ type: "key" }]),
        row("azure", [{ type: "key", form: [{ type: "string", key: "resource", title: "Resource" }] }]),
        row("rhobear", [{ type: "oauth", id: "apple", label: "Apple" }]),
        row("notes", [{ type: "key" }], { source: "mcp" }),
        row("google", [{ type: "key" }]),
        row("openai", [{ type: "oauth", id: "x", label: "ChatGPT" }, { type: "key" }]),
      ]).map((item) => item.id),
    ).toEqual(["openai", "google", "zebra"])
  })

  test("is tried on the cheapest models that write text, never on more than three", () => {
    const image = { capabilities: { input: ["text"], output: ["image"], tools: false } }
    expect(
      trialModels([
        model("unpriced", 0),
        model("big", 9),
        model("image", 0.1, image),
        model("small", 1),
        model("old", 0.2, { status: "deprecated" }),
        model("mid", 3),
        model("off", 0.3, { enabled: false }),
      ]).map((item) => item.id),
    ).toEqual(["small", "mid", "big"])
  })
})
