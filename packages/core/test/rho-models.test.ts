import { expect, test } from "bun:test"
import { listInferenceModels } from "../src/rho/models"

test("lists currently available models from the configured inference endpoint", async () => {
  const calls: { url: string; auth: string | null; redirect: RequestInit["redirect"] }[] = []
  const models = await listInferenceModels("https://proxy.example.test/v1", "synthetic-key", async (input, init) => {
    calls.push({ url: String(input), auth: new Headers(init?.headers).get("authorization"), redirect: init?.redirect })
    return Response.json({ data: [
      { id: "vendor/model-a", label: "Model A", available: true, capabilities: { vision: true, function_calling: true } },
      { id: "vendor/model-b", available: false },
    ] })
  })
  expect(calls).toEqual([{ url: "https://proxy.example.test/v1/models?protocols=responses&protocols=messages", auth: "Bearer synthetic-key", redirect: "error" }])
  expect(models).toEqual([{ id: "vendor/model-a", name: "Model A", vision: true, tools: true }])
})

test("takes the context and the thinking levels the cloud states, and makes none up", async () => {
  const read = (extra: object) =>
    listInferenceModels("https://proxy.example.test/v1", "synthetic-key", async () =>
      Response.json({ data: [{ id: "vendor/model-a", label: "Model A", available: true, capabilities: {}, ...extra }] }),
    ).then((models) => models[0])
  expect(await read({ protocol: "responses", plan_only: true })).toMatchObject({ responses: true, name: "Model A (with a plan)" })
  expect(await read({ protocol: "chat" })).not.toHaveProperty("responses")
  expect(await read({ context_length: 131072, reasoning_efforts: ["low", "xhigh", "low"] })).toMatchObject({
    context: 131072,
    efforts: ["low", "xhigh"],
  })
  expect(await read({ reasoning_efforts: ["none", "low", "high"], recommended_effort: "low" })).toMatchObject({ recommended: "low" })
  expect(await read({ reasoning_efforts: ["none", "high"] })).toMatchObject({ recommended: "high" })
  expect(await read({ reasoning_efforts: ["low"], recommended_effort: "max" })).not.toHaveProperty("recommended")
  for (const extra of [{}, { context_length: null, reasoning_efforts: null }, { context_length: "131072", reasoning_efforts: [] }, { context_length: 0, reasoning_efforts: [1] }])
    expect(await read(extra)).toEqual({ id: "vendor/model-a", name: "Model A", vision: false, tools: false })
})

test("rejects unsafe endpoints and invalid catalogs", async () => {
  let calls = 0
  const send = async () => { calls++; return Response.json({ data: [] }) }
  await expect(listInferenceModels("http://elsewhere.test/v1", "synthetic", send)).rejects.toThrow()
  expect(calls).toBe(0)
  await expect(listInferenceModels("https://proxy.example.test/v1", "synthetic", async () => Response.json({ data: "bad" }))).rejects.toThrow()
})

test("a Claude model the cloud marks as billed at API rates carries that said plainly in its name", async () => {
  const models = await listInferenceModels("https://proxy.example.test/v1", "synthetic-key", async () => Response.json({ data: [
    { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5", available: true, note: "anything the cloud says", capabilities: { vision: true, function_calling: true } },
    { id: "vendor/model-a", label: "Model A", available: true, note: "not a Claude model", capabilities: {} },
  ] }))
  expect(models.map((model) => model.name)).toEqual([
    "Claude Sonnet 5.5 (bills at API rates, uses your allowance faster)",
    "Model A",
  ])
})

test("names carry the version, size and date the id says and the label leaves out", async () => {
  const models = await listInferenceModels("https://proxy.example.test/v1", "synthetic-key", async () => Response.json({ data: [
    { id: "glimmer-1.5-30b", label: "Glimmer", available: true, capabilities: {} },
    { id: "mistralai/Mistral-Small-3.2-24B-Instruct-2506", label: "Mistral Small 3.2 24B", available: true, capabilities: {} },
    { id: "luna", label: "Luna", available: true, capabilities: {} },
    { id: "core", available: true, capabilities: {} },
    { id: "Qwen/Qwen3-VL-30B-A3B-Instruct", label: "Qwen3 VL 30B", available: true, capabilities: {} },
  ] }))
  expect(models.map((model) => [model.id, model.name])).toEqual([
    ["glimmer-1.5-30b", "Glimmer 1.5 30B"],
    ["mistralai/Mistral-Small-3.2-24B-Instruct-2506", "Mistral Small 3.2 24B 2506"],
    ["luna", "Luna"],
    ["core", "core"],
    ["Qwen/Qwen3-VL-30B-A3B-Instruct", "Qwen3 VL 30B"],
  ])
})

test("a Claude model gets its exact name before the note about API rates", async () => {
  const models = await listInferenceModels("https://proxy.example.test/v1", "synthetic-key", async () => Response.json({ data: [
    { id: "claude-haiku-5-5", label: "Claude Haiku", available: true, note: "billed at API rates", capabilities: {} },
  ] }))
  expect(models[0].name).toBe("Claude Haiku 5.5 (bills at API rates, uses your allowance faster)")
})

test("a label longer than 200 signs is kept whole", async () => {
  const label = `Glimmer ${"with a very long description ".repeat(7)}1.5 30B`
  expect(label.length).toBeGreaterThan(200)
  expect(label.length).toBeLessThanOrEqual(256)
  const models = await listInferenceModels("https://proxy.example.test/v1", "synthetic-key", async () => Response.json({ data: [
    { id: "glimmer-1.5-30b", label, available: true, capabilities: {} },
  ] }))
  expect(models[0].name).toBe(label)
})

test("two models of the list that would read the same get what tells them apart", async () => {
  const models = await listInferenceModels("https://proxy.example.test/v1", "synthetic-key", async () => Response.json({ data: [
    { id: "google/gemma-4-31B-it", label: "Gemma 4 31B", available: true, capabilities: {} },
    { id: "google/gemma-4-31B-it-fp8", label: "Gemma 4 31B", available: true, capabilities: {} },
  ] }))
  expect(models.map((model) => model.name)).toEqual(["Gemma 4 31B it", "Gemma 4 31B it fp8"])
})

test("two models of the list whose ids differ only in the maker are told apart", async () => {
  const models = await listInferenceModels("https://proxy.example.test/v1", "synthetic-key", async () => Response.json({ data: [
    { id: "meta-llama/Llama-3.3-70B-Instruct-Turbo", label: "Llama 3.3 70B", available: true, capabilities: {} },
    { id: "nvidia/Llama-3.3-70B-Instruct-Turbo", label: "Llama 3.3 70B", available: true, capabilities: {} },
  ] }))
  expect(models.map((model) => model.name)).toEqual([
    "Llama 3.3 70B Instruct Turbo meta-llama/Llama-3.3-70B-Instruct-Turbo",
    "Llama 3.3 70B Instruct Turbo nvidia/Llama-3.3-70B-Instruct-Turbo",
  ])
})
