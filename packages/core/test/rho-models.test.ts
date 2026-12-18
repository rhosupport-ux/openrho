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
  expect(calls).toEqual([{ url: "https://proxy.example.test/v1/models", auth: "Bearer synthetic-key", redirect: "error" }])
  expect(models).toEqual([{ id: "vendor/model-a", name: "Model A", vision: true, tools: true }])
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
