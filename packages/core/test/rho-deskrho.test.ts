import { describe, expect, test } from "bun:test"
import { deskrhoCard, deskrhoOpen, deskrhoSwitch } from "@openrho/core/rho/deskrho"

const answer = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status })

describe("DeskRho's card", () => {
  test("says where the buyer is, as the account says it", async () => {
    const seen: string[] = []
    const card = await deskrhoCard("https://api.rhobear.ai", "s", async (input, init) => {
      seen.push(`${init?.method} ${input} ${new Headers(init?.headers).get("authorization")}`)
      return answer({ state: "on", number: "+14805550100", agents: true })
    })
    expect(card).toEqual({ state: "on", number: "+14805550100", agents: true })
    expect(seen).toEqual(["GET https://api.rhobear.ai/v1/deskrho/card Bearer s"])
  })

  test("a state or a number we do not know is refused, not shown", async () => {
    for (const value of [{ state: "free", number: null, agents: false }, { state: "on", number: "call me", agents: true }]) {
      await expect(deskrhoCard("https://api.rhobear.ai", "s", async () => answer(value))).rejects.toThrow()
    }
  })

  test("the number picker opens only at an https address", async () => {
    const open = (url: string) => deskrhoOpen("https://api.rhobear.ai", "s", async () => answer({ url }))
    expect(await open("https://desk.rhobear.ai/once/abc")).toEqual({ url: "https://desk.rhobear.ai/once/abc" })
    await expect(open("file:///etc/passwd")).rejects.toThrow()
  })

  test("the switch saves over the settings version it just read", async () => {
    const sent: unknown[] = []
    await deskrhoSwitch("https://api.rhobear.ai", "s", false, async (input, init) => {
      if (init?.method === "PATCH") sent.push(JSON.parse(String(init.body)))
      return answer({ version: 7, settings: {} })
    })
    expect(sent).toEqual([{ version: 7, settings: { deskrhoAgents: false } }])
  })
})
