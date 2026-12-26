import { describe, expect, test } from "bun:test"
import { NotServed } from "../src/not-served.js"

const fields = {
  message: "We're getting GPT-6 Luna back. We've been told you want it. Nothing was charged.",
  model: "gpt-6-luna",
  try_model: { id: "deepseek-v4-flash", name: "DeepSeek V4 Flash" },
}

describe("a model that cannot be served", () => {
  test("is read from the answer itself and from a stream that had begun", () => {
    const expected = { message: fields.message, model: "gpt-6-luna", other: fields.try_model }

    expect(NotServed.decode(JSON.stringify({ error: "model_not_available", ...fields }))).toEqual(expected)
    expect(
      NotServed.decode(
        JSON.stringify({ error: { type: "upstream_error", code: "model_not_available", ...fields }, status: 503 }),
      ),
    ).toEqual(expected)
  })

  test("without another model there is none to offer", () => {
    expect(
      NotServed.decode(JSON.stringify({ error: "model_not_available", ...fields, try_model: null }))?.other,
    ).toBeUndefined()
  })

  test("another host's error of that name is not ours: nobody was told", () => {
    expect(NotServed.decode(JSON.stringify({ error: { code: "model_not_available", message: "No." } }))).toBeUndefined()
    expect(NotServed.decode(JSON.stringify({ error: "overloaded", ...fields }))).toBeUndefined()
    expect(NotServed.decode("model_not_available")).toBeUndefined()
    expect(NotServed.decode(undefined)).toBeUndefined()
  })
})
