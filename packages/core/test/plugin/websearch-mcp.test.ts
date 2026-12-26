import { describe, expect } from "bun:test"
import { Effect, Layer, Schema } from "effect"
import { WebSearchMcp } from "@openrho/core/plugin/websearch/mcp"
import { testEffect } from "../lib/effect"

const it = testEffect(Layer.empty)

describe("WebSearchMcp.parseResponse", () => {
  const output = Schema.Struct({ value: Schema.String })
  const events = (...messages: object[]) =>
    messages.map((message) => `event: message\ndata: ${JSON.stringify(message)}\n\n`).join("")

  it.effect("skips notifications and requests sent ahead of the response (#61887)", () =>
    Effect.gen(function* () {
      const body = events(
        { jsonrpc: "2.0", method: "notifications/message", params: { level: "info", data: "searching" } },
        { jsonrpc: "2.0", id: 7, method: "ping" },
        { jsonrpc: "2.0", id: 1, result: { value: "found" } },
      )
      expect(yield* WebSearchMcp.parseResponse(body, output)).toEqual({ value: "found" })
      expect(
        (yield* WebSearchMcp.parseResponse(
          events({ jsonrpc: "2.0", id: 1, error: { code: -32000, message: "quota exceeded" } }),
          output,
        ).pipe(Effect.flip)).message,
      ).toBe("quota exceeded")
    }),
  )
})
