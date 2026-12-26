import { describe, expect, test } from "bun:test"
import { askEngines } from "./auto-clear-ask"

const engine = (url: string, sessions: Record<string, string> = {}) => {
  const asked: string[][] = []
  return {
    conn: { type: "http" as const, http: { url } },
    asked,
    ctx: {
      sdk: {
        api: {
          experimental: {
            memoryDisk: { copies: { run: async (input: { inUse: string[] }) => void asked.push(input.inUse) } },
          },
        },
      },
      data: { session: { get: (id: string) => (sessions[id] ? { location: { directory: sessions[id] } } : undefined) } },
    },
  }
}

describe("asking the engines to clear old copies", () => {
  test("asks each listed engine, with the folders its own chats have open", async () => {
    const here = engine("http://127.0.0.1:1", { one: "/copies/one" })
    const there = engine("http://elsewhere:2")

    askEngines(
      {
        servers: { list: () => [here.conn, there.conn] },
        serverCtx: (key) => [here, there].find((each) => each.conn.http.url === key)?.ctx,
      },
      [
        { type: "session", server: "http://127.0.0.1:1", sessionId: "one" },
        { type: "draft", server: "http://elsewhere:2", directory: "/copies/two" },
      ],
    )

    expect(here.asked).toEqual([["/copies/one"]])
    expect(there.asked).toEqual([["/copies/two"]])
  })

  test("an engine with no context yet is left alone", () => {
    expect(() => askEngines({ servers: { list: () => [engine("http://x:3").conn] }, serverCtx: () => undefined }, [])).not.toThrow()
  })
})
