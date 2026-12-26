import { expect, test } from "bun:test"
import { OwnAddress } from "../src/rho/own-address"

const answer =
  (status: number, body: unknown = "") =>
  async () =>
    new Response(typeof body === "string" ? body : JSON.stringify(body), { status })

test("an address is taken as people copy it", () => {
  for (const text of [
    "https://a.test/v1",
    " a.test/v1/ ",
    "https://a.test/v1/chat/completions",
    "https://a.test/v1/models?x=1",
  ])
    expect(OwnAddress.clean(text)).toBe("https://a.test/v1")
  expect(OwnAddress.clean("http://192.168.1.4:8000/v1")).toBe("http://192.168.1.4:8000/v1")
  for (const text of ["file:///etc", "https://me:secret@a.test", "", "ftp://a.test"])
    expect(() => OwnAddress.clean(text)).toThrow()
  expect(OwnAddress.same("https://a.test/v1/", "https://a.test/v1/models")).toBe(true)
  expect(OwnAddress.same("https://a.test/v1", "https://b.test/v1")).toBe(false)
})

test("it says which models are there and only what the address says about them", async () => {
  const calls: { url: string; init?: RequestInit }[] = []
  const said = await OwnAddress.ask(
    { address: "a.test/v1/", key: "synthetic", headers: { "x-team": "1" } },
    async (url, init) => {
      calls.push({ url: String(url), init })
      return Response.json({
        data: [
          { id: "one", max_model_len: 131072 },
          {
            id: "two",
            architecture: { input_modalities: ["text", "image"] },
            reasoning_efforts: ["low", "high", "low"],
          },
          { name: "no id" },
        ],
      })
    },
  )
  expect(said).toMatchObject({ state: "ok", address: "https://a.test/v1", status: 200 })
  expect(said.models).toEqual([
    { id: "one", context: 131072 },
    { id: "two", images: true, levels: ["low", "high"] },
  ])
  expect(calls.map((call) => call.url)).toEqual(["https://a.test/v1/models"])
  expect(calls[0].init?.headers).toMatchObject({ authorization: "Bearer synthetic", "x-team": "1" })
  expect(calls[0].init?.redirect).toBe("manual")
})

test("it says whose fault it is", async () => {
  const state = async (send: () => Promise<Response>, model?: string) =>
    (await OwnAddress.ask({ address: "https://a.test/v1", model }, send)).state
  expect(await state(answer(401))).toBe("key")
  expect(await state(answer(403))).toBe("key")
  expect(await state(answer(404))).toBe("models")
  expect(await state(answer(200, "<html>"))).toBe("models")
  expect(await state(answer(500))).toBe("refused")
  expect(await state(answer(404), "one")).toBe("address")
  expect(await state(() => Promise.reject(new Error("no route")))).toBe("silent")
  expect((await OwnAddress.ask({ address: "not an address" }, answer(200))).state).toBe("address")
})

test("without a list, one short message to the named model is the proof", async () => {
  const said = await OwnAddress.ask({ address: "https://a.test/v1", model: "one" }, async (url) =>
    String(url).endsWith("/models") ? new Response("", { status: 404 }) : Response.json({ choices: [{}] }),
  )
  expect(said).toMatchObject({ state: "ok", models: [{ id: "one" }] })
})

test("OpenAI's thinking models are called the newer way where the address knows it", async () => {
  const ask = async (status: number) => {
    const calls: string[] = []
    const said = await OwnAddress.ask({ address: "a.test/v1" }, async (url, init) => {
      calls.push(`${init?.method ?? "GET"} ${url} ${init?.body ?? ""}`.trim())
      return String(url).endsWith("/models")
        ? Response.json({
            data: [{ id: "openai/gpt-5.4-mini" }, { id: "o3" }, { id: "gpt-4o" }, { id: "gpt-oss-120b" }],
          })
        : new Response("{}", { status })
    })
    return { models: said.models, calls }
  }
  const knows = await ask(400)
  expect(knows.calls).toEqual(["GET https://a.test/v1/models", "POST https://a.test/v1/responses {}"])
  expect(knows.models.flatMap((model) => (model.responses ? model.id : []))).toEqual(["openai/gpt-5.4-mini", "o3"])
  expect((await ask(404)).models.some((model) => model.responses)).toBe(false)
})
