import { expect, test } from "bun:test"
import { exactName, exactNames } from "../src/rho/model-name"

// Real ids and the names this repo shows them by: packages/app/src/openrho/market/model-facts.json,
// plus the pairs the brief names from the cloud's list.
const real: [string, string | undefined, string][] = [
  ["glm-5.3-flash", "GLM 5.3 Flash", "GLM 5.3 Flash"],
  ["google/gemma-3-4b-it", "Gemma 3 4B", "Gemma 3 4B"],
  ["google/gemma-3-12b-it", "Gemma 3 12B", "Gemma 3 12B"],
  ["google/gemma-3-27b-it", "Gemma 3 27B", "Gemma 3 27B"],
  ["google/gemma-4-26B-A4B-it", "Gemma 4 26B", "Gemma 4 26B"],
  ["google/gemma-4-31B-it", "Gemma 4 31B", "Gemma 4 31B"],
  ["google/gemma-4-31B-it-Ultra", "Gemma 4 31B Ultra", "Gemma 4 31B Ultra"],
  ["mistralai/Mistral-Small-3.2-24B-Instruct-2506", "Mistral Small 3.2 24B", "Mistral Small 3.2 24B 2506"],
  ["mistralai/Mistral-Small-24B-Instruct-2501", "Mistral Small 24B 2501", "Mistral Small 24B 2501"],
  ["mistralai/Mistral-Nemo-Instruct-2407", "Mistral Nemo 2407", "Mistral Nemo 2407"],
  ["deepseek-ai/DeepSeek-V4-Flash-0731", "DeepSeek V4 Flash 0731", "DeepSeek V4 Flash 0731"],
  ["deepseek-ai/DeepSeek-V4.1-Flash", "DeepSeek V4.1 Flash", "DeepSeek V4.1 Flash"],
  ["deepseek-ai/DeepSeek-V4-Pro", "DeepSeek V4 Pro", "DeepSeek V4 Pro"],
  ["deepseek-ai/DeepSeek-V4-Pro-0813", "DeepSeek V4 Pro 0813", "DeepSeek V4 Pro 0813"],
  ["deepseek-ai/DeepSeek-R1-0528", "DeepSeek R1 0528", "DeepSeek R1 0528"],
  ["deepseek-ai/DeepSeek-V3.1", "DeepSeek V3.1", "DeepSeek V3.1"],
  ["deepseek-ai/DeepSeek-V3.2", "DeepSeek V3.2", "DeepSeek V3.2"],
  ["Qwen/Qwen3-VL-30B-A3B-Instruct", "Qwen3 VL 30B", "Qwen3 VL 30B"],
  ["Qwen/Qwen3-VL-235B-A22B-Instruct", "Qwen3 VL 235B", "Qwen3 VL 235B"],
  ["Qwen/Qwen3-235B-A22B-Instruct-2507", "Qwen3 235B 2507", "Qwen3 235B 2507"],
  ["Qwen/Qwen3-Coder-480B-A35B-Instruct-Turbo", "Qwen3 Coder 480B", "Qwen3 Coder 480B"],
  ["Qwen/Qwen3-Next-80B-A3B-Instruct", "Qwen3 Next 80B", "Qwen3 Next 80B"],
  ["Qwen/Qwen3-30B-A3B", "Qwen3 30B", "Qwen3 30B"],
  ["Qwen/Qwen3-32B", "Qwen3 32B", "Qwen3 32B"],
  ["Qwen/Qwen3-14B", "Qwen3 14B", "Qwen3 14B"],
  ["Qwen/Qwen2.5-72B-Instruct", "Qwen2.5 72B", "Qwen2.5 72B"],
  ["Qwen/Qwen3.5-9B", "Qwen3.5 9B", "Qwen3.5 9B"],
  ["Qwen/Qwen3.5-27B", "Qwen3.5 27B", "Qwen3.5 27B"],
  ["Qwen/Qwen3.5-35B-A3B", "Qwen3.5 35B", "Qwen3.5 35B"],
  ["Qwen/Qwen3.5-397B-A17B", "Qwen3.5 397B", "Qwen3.5 397B"],
  ["Qwen/Qwen3.6-27B", "Qwen3.6 27B", "Qwen3.6 27B"],
  ["Qwen/Qwen4-35B-A3B", "Qwen4 35B", "Qwen4 35B"],
  ["nvidia/NVIDIA-Nemotron-3.5-Lightning", "Nemotron 3.5 Lightning", "Nemotron 3.5 Lightning"],
  ["zai-org/GLM-5.3", "GLM 5.3", "GLM 5.3"],
  ["zai-org/GLM-4.6", "GLM 4.6", "GLM 4.6"],
  ["moonshotai/Kimi-K3.1-Pro", "Kimi K3.1 Pro", "Kimi K3.1 Pro"],
  ["moonshotai/Kimi-K2.6", "Kimi K2.6", "Kimi K2.6"],
  ["inclusionAI/Ling-3.0-flash", "Ling 3.0 Flash", "Ling 3.0 Flash"],
  ["inclusionAI/Ling-3.2-flash", "Ling 3.2 Flash", "Ling 3.2 Flash"],
  ["inclusionAI/LingSante-3.1-air-VL", "LingSante 3.1 Air VL", "LingSante 3.1 Air VL"],
  ["meta-llama/Llama-3.3-70B-Instruct-Turbo", "Llama 3.3 70B", "Llama 3.3 70B"],
  ["meta-llama/Llama-4-Scout-17B-16E-Instruct", "Llama 4 Scout 17B", "Llama 4 Scout 17B"],
  ["meta-llama/Llama-Guard-4-12B", "Llama Guard 4 12B", "Llama Guard 4 12B"],
  ["meta-llama/Meta-Llama-3.1-8B-Instruct-Turbo", "Llama 3.1 8B", "Llama 3.1 8B"],
  ["meta-models/Muse-Glimmer-30B", "Muse Glimmer 30B", "Muse Glimmer 30B"],
  ["microsoft/phi-4", "Phi 4", "Phi 4"],
  ["openai/gpt-oss-20b", "gpt-oss 20b", "gpt-oss 20b"],
  ["RadixArk/DaisyRose-27B", "DaisyRose 27B", "DaisyRose 27B"],
  ["thinkingmachines/Inkling-2-Mini", "Inkling 2 Mini", "Inkling 2 Mini"],
  ["thinkingmachines/Inkling-Small", "Inkling Small", "Inkling Small"],
  // The pairs the brief names.
  ["claude-haiku-5-5", "Claude Haiku 5.5", "Claude Haiku 5.5"],
  ["google/gemma-4-31B-it-turbo", "Gemma 4 31B turbo", "Gemma 4 31B turbo"],
  ["gpt-oss-120b", "gpt-oss-120b", "gpt-oss-120b"],
  ["glimmer-1.5-30b", "Glimmer", "Glimmer 1.5 30B"],
  ["glimmer-1.5-30b", undefined, "glimmer-1.5-30b"],
  // A version 3 in the label does not say the size 3B.
  ["org/Some-3-3B", "Some 3", "Some 3 3B"],
  ["luna", "Luna", "Luna"],
  ["core", "Core", "Core"],
]

test.each(real)("names %s with label %s", (id, label, expected) => {
  expect(exactName(id, label)).toBe(expected)
})

test("running a name through again changes nothing", () => {
  for (const [id, label] of real) {
    const once = exactName(id, label)
    expect(exactName(id, once)).toBe(once)
  }
})

test("adds only the parts the label leaves out, in the order of the id", () => {
  expect(exactName("claude-haiku-5-5", "Claude Haiku")).toBe("Claude Haiku 5.5")
  expect(exactName("google/gemma-4-31B-it", "Gemma")).toBe("Gemma 4 31B")
  expect(exactName("Qwen/Qwen3.5-9B", "Qwen3.5")).toBe("Qwen3.5 9B")
  expect(exactName("mistralai/Mistral-Small-3.2-24B-Instruct-2506", "Mistral Small 3.2")).toBe(
    "Mistral Small 3.2 24B 2506",
  )
  expect(exactName("deepseek-ai/DeepSeek-V4-Flash", "DeepSeek Flash")).toBe("DeepSeek Flash V4")
  expect(exactName("some-model-5.3", "Some Model")).toBe("Some Model 5.3")
  expect(exactName("some-model-v4.1", "Some Model")).toBe("Some Model v4.1")
  expect(exactName("some-model-0.6b", "Some Model")).toBe("Some Model 0.6B")
  expect(exactName("some-model-4B", "Some Model")).toBe("Some Model 4B")
  expect(exactName("some-model-0731", "Some Model")).toBe("Some Model 0731")
  expect(exactName("some-model-2507", "Some Model")).toBe("Some Model 2507")
  expect(exactName("some-model-20251001", "Some Model")).toBe("Some Model 20251001")
})

test("an id that says nothing leaves the label as it is", () => {
  expect(exactName("luna", "Luna")).toBe("Luna")
  expect(exactName("core", "Core")).toBe("Core")
  expect(exactName("luna")).toBe("luna")
})

test("a label that is already the id is not changed", () => {
  expect(exactName("claude-haiku-5-5", "claude-haiku-5-5")).toBe("claude-haiku-5-5")
  expect(exactName("glimmer-1.5-30b", "glimmer-1.5-30b")).toBe("glimmer-1.5-30b")
  expect(exactName("gpt-oss-120b", "gpt-oss-120b")).toBe("gpt-oss-120b")
})

test("a label longer than 200 signs is kept whole", () => {
  const label = `Glimmer ${"with a very long description ".repeat(7)}1.5 30B`
  expect(label.length).toBeGreaterThan(200)
  expect(label.length).toBeLessThanOrEqual(256)
  expect(exactName("glimmer-1.5-30b", label)).toBe(label)
})

test("two models that would read the same both get what tells them apart", () => {
  expect(
    exactNames([
      { id: "google/gemma-4-31B-it", label: "Gemma 4 31B" },
      { id: "google/gemma-4-31B-it-fp8", label: "Gemma 4 31B" },
    ]),
  ).toEqual(["Gemma 4 31B it", "Gemma 4 31B it fp8"])
  expect(
    exactNames([
      { id: "Qwen/Qwen3-VL-30B-A3B-Instruct", label: "Qwen3 VL 30B" },
      { id: "Qwen/Qwen3-VL-30B-A3B", label: "Qwen3 VL 30B" },
    ]),
  ).toEqual(["Qwen3 VL 30B A3B Instruct", "Qwen3 VL 30B A3B"])
  expect(exactNames([{ id: "glimmer-1.5-30b", label: "Glimmer" }])).toEqual(["Glimmer 1.5 30B"])
})

test("two models whose ids differ only in the maker are still told apart", () => {
  expect(
    exactNames([
      { id: "meta-llama/Llama-3.3-70B-Instruct-Turbo", label: "Llama 3.3 70B" },
      { id: "nvidia/Llama-3.3-70B-Instruct-Turbo", label: "Llama 3.3 70B" },
    ]),
  ).toEqual([
    "Llama 3.3 70B Instruct Turbo meta-llama/Llama-3.3-70B-Instruct-Turbo",
    "Llama 3.3 70B Instruct Turbo nvidia/Llama-3.3-70B-Instruct-Turbo",
  ])
})

test("a model that already reads as a name another was given is told apart too", () => {
  expect(
    exactNames([
      { id: "google/gemma-4-31B-it", label: "Gemma 4 31B" },
      { id: "google/gemma-4-31B-it-fp8", label: "Gemma 4 31B" },
      { id: "google/gemma-4-31B-it-turbo", label: "Gemma 4 31B it" },
    ]),
  ).toEqual([
    "Gemma 4 31B it google/gemma-4-31B-it",
    "Gemma 4 31B it fp8",
    "Gemma 4 31B it google/gemma-4-31B-it-turbo",
  ])
})

test("a release date written with hyphens stays one date", () => {
  expect(exactName("gpt-4o-2024-08-06", "GPT-4o")).toBe("GPT-4o 2024-08-06")
  expect(exactName("gpt-4o-2024-08-06", "GPT-4o 2024-08-06")).toBe("GPT-4o 2024-08-06")
})
