import { expect, test } from "bun:test"
import { pressSend } from "./send-machine"

test("a press sends once, also on a double press", () => {
  const first = pressSend({ type: "ready" })
  expect(first.go).toBe(true)
  expect(first.send).toEqual({ type: "sending" })

  const second = pressSend(first.send)
  expect(second.go).toBe(false)
  expect(second.send).toBe(first.send)

  expect(pressSend({ type: "sent" }).go).toBe(false)
})
