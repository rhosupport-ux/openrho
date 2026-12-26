import { describe, expect, test } from "bun:test"
import { about, costOf, turned, type ChatConnectors } from "./chat-connectors-model"

const item = (server: string, tokens: number, on = false, connected = true) => ({
  server,
  name: server,
  tokens,
  on,
  connected,
})

const chat = (...connectors: ReturnType<typeof item>[]): ChatConnectors => ({ connectors, most: 1500, finding: 260 })

describe("what a chat's connectors cost", () => {
  test("nothing while none is on", () => {
    expect(costOf(chat(item("notion", 400), item("mail", 900)))).toBe(0)
  })

  test("only what is on and works counts", () => {
    expect(costOf(chat(item("notion", 400, true), item("mail", 900), item("drive", 300, true, false)))).toBe(400)
  })

  test("above the limit their tools are looked up, which costs less", () => {
    expect(costOf(chat(item("notion", 900, true), item("mail", 900, true)))).toBe(260)
  })

  test("turning one on touches that one only", () => {
    const next = turned(chat(item("notion", 400), item("mail", 900)), "mail", true)

    expect(next.connectors.map((entry) => entry.on)).toEqual([false, true])
    expect(costOf(next)).toBe(900)
  })

  test("is said in round numbers, never as nothing", () => {
    expect([3, 293, 1239].map(about)).toEqual([10, 290, 1200])
  })
})
