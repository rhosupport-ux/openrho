import { expect, test } from "bun:test"
import { drawPictures } from "@openrho/core/rho/picture"

const CLOUD = "https://api.rhobear.ai"
const png = new Uint8Array([137, 80, 78, 71])
const ordered = (images: { url: string; mime: string }[]) => {
  const asked: { url: string; method?: string; body?: string; auth?: string }[] = []
  const send = async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    asked.push({
      url,
      method: init?.method,
      body: init?.body as string | undefined,
      auth: new Headers(init?.headers).get("authorization") ?? undefined,
    })

    return url.endsWith("/v1/images")
      ? Response.json({ operationId: "op-1", images })
      : new Response(png, { headers: { "content-type": "image/png" } })
  }

  return { asked, send: send as typeof fetch }
}

test("one order draws the pictures; they come back as data, and the sign-in goes with the order only", async () => {
  const { asked, send } = ordered([
    { url: "/v1/images/a?exp=1&sig=s", mime: "image/png" },
    { url: "/v1/images/b?exp=1&sig=s", mime: "image/png" },
  ])

  expect(await drawPictures(CLOUD, "secret", { prompt: "a bear", operation: "op-1" }, send)).toEqual({
    pictures: ["data:image/png;base64,iVBORw==", "data:image/png;base64,iVBORw=="],
  })
  expect(asked[0]).toMatchObject({ method: "POST", auth: "Bearer secret" })
  expect(JSON.parse(asked[0]!.body!)).toEqual({ operationId: "op-1", prompt: "a bear" })
  expect(asked.slice(1).map((call) => call.auth)).toEqual([undefined, undefined])
  expect(asked.filter((call) => call.method === "POST")).toHaveLength(1)
})

test("a picture from anywhere else is never fetched", async () => {
  const { asked, send } = ordered([{ url: "https://elsewhere.example/a.png", mime: "image/png" }])

  await expect(drawPictures(CLOUD, "secret", { prompt: "a bear", operation: "op-1" }, send)).rejects.toThrow()
  expect(asked).toHaveLength(1)
})

test("the cloud's refusal is told by its name", async () => {
  const send = (async () => Response.json({ error: "allowance_exhausted" }, { status: 402 })) as unknown as typeof fetch

  await expect(drawPictures(CLOUD, "s", { prompt: "a bear", operation: "op-1" }, send)).rejects.toThrow(
    "allowance_exhausted",
  )
})
