import { expect, test } from "bun:test"
import { accountThinking, changeAccountSettings } from "@openrho/core/rho/account-settings"

const cloud = "https://api.rhobear.ai"
const answer = (value: unknown) => new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } })
const thinking = (settings: unknown) => accountThinking(cloud, "s", async () => answer({ version: 3, settings }))

test("the account's choice is read, and one it never made or we do not know is no choice", async () => {
  expect(await thinking({ thinking: "open" })).toBe("open")
  expect(await thinking({})).toBeUndefined()
  expect(await thinking({ thinking: "sideways" })).toBeUndefined()
})

test("a change names only its own key, over the version just read", async () => {
  const sent: unknown[] = []
  await changeAccountSettings(cloud, "s", { thinking: "hidden" }, async (_, init) => {
    if (init?.method === "PATCH") sent.push(JSON.parse(String(init.body)))
    return answer({ version: 3, settings: { deskrhoAgents: true } })
  })
  expect(sent).toEqual([{ version: 3, settings: { thinking: "hidden" } }])
})

test("an account that refuses is an error, so the person hears of it", async () => {
  const refuse = changeAccountSettings(cloud, "s", { thinking: "open" }, async (_, init) =>
    init?.method === "PATCH" ? new Response("{}", { status: 409 }) : answer({ version: 1, settings: {} }),
  )
  await expect(refuse).rejects.toThrow("409")
})
