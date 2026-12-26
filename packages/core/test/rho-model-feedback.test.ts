import { expect, test } from "bun:test"
import { sendModelFeedback } from "@openrho/core/rho/account"

test("a thumbs down goes to the model's feedback, never to the safety reports", async () => {
  const sent: { url: string; auth: string | null; body: unknown }[] = []
  await sendModelFeedback(
    { url: "https://api.rhobear.ai", token: "session" },
    { model: "our-model", thumb: "down" },
    async (input, init) => {
      sent.push({
        url: String(input),
        auth: new Headers(init?.headers).get("authorization"),
        body: JSON.parse(String(init?.body)),
      })

      return Response.json({ model: "our-model", thumb: "down" })
    },
  )

  expect(sent).toEqual([
    {
      url: "https://api.rhobear.ai/v1/models/feedback",
      auth: "Bearer session",
      body: { model: "our-model", thumb: "down" },
    },
  ])
})
