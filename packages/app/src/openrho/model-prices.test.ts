import { describe, expect, test } from "bun:test"
import { decodePrices, modelPage, readPrices, soldCount } from "./model-prices"

const row = {
  id: "google/gemma-3-4b-it",
  name: "Gemma 3 4B",
  maker: "Google",
  provider: "DeepInfra",
  inputPerM: 0.02,
  outputPerM: 0.04,
  unitPrice: null,
  unit: "1M tokens",
}

describe("the public price list", () => {
  test("reads token prices and per-unit prices", () => {
    const voice = { ...row, id: "voice", inputPerM: null, outputPerM: null, unitPrice: 12, unit: "1M characters" }
    expect(decodePrices({ models: [row, voice] }).models.map((item) => item.unitPrice ?? item.inputPerM)).toEqual([
      0.02, 12,
    ])
  })

  test("a model that only comes with a plan says so, and every other one says nothing", () => {
    expect(decodePrices({ models: [row, { ...row, planOnly: true }] }).models.map((item) => item.planOnly)).toEqual([
      undefined,
      true,
    ])
  })

  test("an answer that is not the list is a failure, never an empty list", async () => {
    // SAFETY: readPrices calls the fetch it is given with a URL and options only.
    const answer = (body: unknown, status = 200) =>
      (async () => Response.json(body, { status })) as unknown as typeof fetch

    expect(await readPrices(answer({ models: [row] }))).toHaveLength(1)
    await expect(readPrices(answer({ error: "unauthorized" }, 401))).rejects.toThrow("401")
    await expect(readPrices(answer({ error: "nope" }))).rejects.toThrow()
  })

  test("asks for the plan models too: the cloud lists them only to a reader that says it can call them", async () => {
    const asked: string[] = []
    await readPrices(
      Object.assign(async (url: string | URL | Request) => (asked.push(String(url)), Response.json({ models: [] })), {
        preconnect: fetch.preconnect,
      }),
    )
    expect(asked).toEqual(["https://api.rhobear.ai/v1/models/prices?protocols=responses"])
  })

  test("a model that only comes with a plan is not counted as sold", () => {
    expect(soldCount([{ planOnly: true }, { planOnly: false }, {}])).toBe(2)
  })

  test("a model's page keeps the maker's prefix", () => {
    expect(modelPage("google/gemma 3")).toBe("https://api.rhobear.ai/buy/api/models/google/gemma%203")
  })
})
