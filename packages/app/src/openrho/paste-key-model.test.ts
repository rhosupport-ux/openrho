import { describe, expect, test } from "bun:test"
import type { IntegrationInfo, ModelListOutput } from "@openrho/client/promise"
import { firstToEnd, keyProvider, pasteable, trialModels } from "./paste-key-model"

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

describe("trying a new key", () => {
  const after = <T>(ms: number, value: T) => new Promise<T>((done) => setTimeout(() => done(value), ms))

  test("a silent model does not hold the key: the next one answers beside it, and the silent one is called off", async () => {
    let calledOff = false

    const outcome = await firstToEnd(
      ["silent", "quick"],
      (name, signal) => {
        if (name === "quick") return after(1, { end: name })
        signal.addEventListener("abort", () => (calledOff = true))

        return new Promise(() => {})
      },
      5,
    )

    expect(outcome).toEqual({ end: "quick" })
    expect(calledOff).toBe(true)
  })

  test("a failure moves on at once, and the last failure is told when nothing answers", async () => {
    const tried: string[] = []

    const outcome = await firstToEnd(
      ["a", "b"],
      async (name) => {
        tried.push(name)
        throw new Error(name)
      },
      60_000,
    )

    expect(tried).toEqual(["a", "b"])
    expect(outcome).toEqual({ failed: new Error("b") })
  })

  test("the first answer spares the rest", async () => {
    const tried: string[] = []
    await firstToEnd(["a", "b"], async (name) => (tried.push(name), { end: name }), 60_000)
    expect(tried).toEqual(["a"])
  })
})

test("a search service is no choice for a model key: there is nothing to try it on", () => {
  const row = (id: string, source?: string) =>
    // SAFETY: only the fields pasteable reads.
    ({
      id,
      name: id,
      methods: [{ type: "key" }],
      ...(source && { metadata: { source } }),
    }) as unknown as IntegrationInfo

  expect(pasteable([row("exa", "websearch"), row("openai"), row("files", "mcp")]).map((item) => item.id)).toEqual([
    "openai",
  ])
})
