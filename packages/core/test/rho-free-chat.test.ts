import { afterEach, describe, expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { CredentialVault } from "../src/rho/credential-vault"
import { installationID } from "../src/rho/computer-id"
import type { Fetch } from "../src/rho/device"
import { FreeChat } from "../src/rho/free-chat"
import { provisionInferenceKey } from "../src/rho/inference"
import { makeRhoPanels } from "../src/rho/panels"
import { commitCloudCredential, readCloudCredential } from "../src/rho/session"

const FLASH = "deepseek-ai/DeepSeek-V4-Flash-0731"
const key = { baseUrl: "https://proxy.example.test/v1", token: "synthetic-key" }

const answer = {
  card: "ok",
  limit_tokens: 1_000_000,
  used_tokens: 250_000,
  messages: 100,
  messages_left: 75,
  resets_at: "2027-01-01T00:00:00Z",
  models: [FLASH],
  pays: "free",
  pays_other: "credit",
}

const state: FreeChat.State = {
  card: "ok",
  limit: 1_000_000,
  used: 250_000,
  resetsAt: "2027-01-01T00:00:00Z",
  models: [FLASH],
  pays: "free",
  paysOther: "credit",
}

const COMPUTER = "3f0c1f8e-computer"

const replies = (response: Response): Fetch => async () => response

describe("reading what is left", () => {
  test("asks the proxy with the app's own key", async () => {
    const asked: unknown[] = []
    const send: Fetch = async (url, init) => {
      asked.push([String(url), init?.method, new Headers(init?.headers).get("authorization")])
      return Response.json(answer)
    }

    expect(await FreeChat.read(key, send)).toEqual(state)
    expect(asked).toEqual([["https://proxy.example.test/v1/chat/free", "GET", "Bearer synthetic-key"]])
  })

  test("switched off is null", async () => {
    expect(await FreeChat.read(key, replies(new Response("", { status: 404 })))).toBeNull()
  })

  test.each([
    ["an error", new Response("", { status: 503 })],
    ["no numbers", Response.json({ ...answer, used_tokens: undefined })],
    ["no free model at all", Response.json({ ...answer, models: [] })],
    ["a number below zero", Response.json({ ...answer, used_tokens: -1 })],
    ["an amount of nothing", Response.json({ ...answer, limit_tokens: 0 })],
    ["another word for the card", Response.json({ ...answer, card: "maybe" })],
    ["nobody named as payer", Response.json({ ...answer, pays: undefined })],
    ["another word for the payer", Response.json({ ...answer, pays_other: "wallet" })],
    ["no day", Response.json({ ...answer, resets_at: "soon" })],
  ])("%s is an error, not a zero", async (_name, response) => {
    await expect(FreeChat.read(key, replies(response))).rejects.toThrow()
  })
})

describe("checking a card", () => {
  test("gives Stripe's own address", async () => {
    const url = "https://checkout.stripe.com/c/pay/cs_test"

    expect(await FreeChat.card(key, COMPUTER, replies(Response.json({ url })))).toEqual({ url })
  })

  test.each(["https://checkout.stripe.com.evil.test/c", "http://checkout.stripe.com/c", "javascript:alert(1)", ""])(
    "never opens another address: %s",
    async (url) => {
      await expect(FreeChat.card(key, COMPUTER, replies(Response.json({ url })))).rejects.toThrow()
    },
  )

  test("names the computer by its random id", async () => {
    const asked: unknown[] = []
    await FreeChat.card(key, COMPUTER, async (url, init) => {
      asked.push([String(url), init?.method, new Headers(init?.headers).get("x-rhobear-device")])
      return Response.json({ url: "https://checkout.stripe.com/c/pay/cs_test" })
    })
    expect(asked).toEqual([["https://proxy.example.test/v1/chat/free/card", "POST", COMPUTER]])
  })

  test("a card that was checked already needs no address", async () => {
    expect(await FreeChat.card(key, COMPUTER, replies(Response.json({ error: "card_already_ok" }, { status: 409 })))).toEqual({})
  })

  test("neither does a plan, which stands for one", async () => {
    expect(await FreeChat.card(key, COMPUTER, replies(Response.json({ error: "plan" }, { status: 409 })))).toEqual({})
  })

  test("a computer whose free chat belongs to another account is told so, in the server's words", async () => {
    const said = "This computer already has its free messages on another account."
    const answer = (body: unknown) => FreeChat.card(key, COMPUTER, replies(Response.json(body, { status: 409 })))
    expect(await answer({ error: "place_used", message: said })).toEqual({ said })
    expect(await answer({ error: "place_used" })).toEqual({ said: FreeChat.PLACE_USED })
    // A reason this version does not know yet is said just the same.
    expect(await answer({ error: "later", message: "Not today." })).toEqual({ said: "Not today." })
  })

  test("any other no is not taken for a checked card", async () => {
    await expect(FreeChat.card(key, COMPUTER, replies(Response.json({ error: "later" }, { status: 409 })))).rejects.toThrow()
  })

  test("too often is an error", async () => {
    await expect(FreeChat.card(key, COMPUTER, replies(Response.json({ error: "slow_down" }, { status: 429 })))).rejects.toThrow()
  })
})

test("a refusal is known in both of the proxy's shapes, and nothing else is one", () => {
  expect(FreeChat.refusal(402, { error: "free_chat_card_needed" })).toBe("card")
  expect(FreeChat.refusal(402, { error: { code: "free_chat_used_up" } })).toBe("used-up")
  expect(FreeChat.refusal(402, { error: "free_context_too_long" })).toBe("too-long")
  expect(FreeChat.refusal(409, { error: "free_chat_used_up" })).toBe("used-up")
  expect(FreeChat.refusal(409, { error: "conflict" })).toBeUndefined()
  expect(FreeChat.refusal(429, { error: "slow_down" })).toBe("slow")
  expect(FreeChat.refusal(400, { error: "free_chat_model", models: ["vendor/sees"] })).toBe("no-pictures")
  expect(FreeChat.refusal(400, { error: "bad_request" })).toBeUndefined()
  expect(FreeChat.refusal(402, { error: "insufficient_credit" })).toBeUndefined()
  expect(FreeChat.refusal(402, { error: "toString" })).toBeUndefined()
  expect(FreeChat.refusal(500, { error: "free_chat_used_up" })).toBeUndefined()
  expect(FreeChat.refusal(402, undefined)).toBeUndefined()
})

describe("the random id of this installation", () => {
  test("is made once and kept, and a broken one is made again", async () => {
    const home = await mkdtemp(join(tmpdir(), "computer-id-"))
    try {
      const id = installationID(home)
      expect(id).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
      expect(installationID(home)).toBe(id)
      await writeFile(join(home, "computer-id"), "no id\r\n: at all")
      expect(installationID(home)).toMatch(/^[A-Za-z0-9_-]{8,64}$/)
      expect(installationID(home)).toBe(installationID(home))
    } finally {
      await rm(home, { recursive: true, force: true })
    }
  })
})

describe("how a chat asks to be paid", () => {
  const asked = { model: FLASH, state }

  test.each([
    ["free messages are left", {}, "free"],
    ["the month is used up and credit would pay: not before it was said", { state: { ...state, used: 1_000_000, pays: "credit" as const } }, "free"],
    ["it was said", { state: { ...state, used: 1_000_000, pays: "credit" as const }, said: state.resetsAt }, "auto"],
    ["it was said last month", { said: "2026-12-01T00:00:00Z" }, "free"],
    ["credit pays because no card was checked: the line says so before", { state: { ...state, card: "none" as const, pays: "credit" as const } }, "auto"],
    ["the month is used up and a plan would pay: not before it was said", { state: { ...state, used: 1_000_000, pays: "plan" as const } }, "free"],
    ["a plan, and it was said", { state: { ...state, used: 1_000_000, pays: "plan" as const }, said: state.resetsAt }, "auto"],
    ["a plan from the first word", { state: { ...state, pays: "plan" as const } }, "auto"],
    ["a model that is never free", { model: "claude-opus-5-6" }, "auto"],
    ["not read", { state: undefined }, "auto"],
  ])("%s", (_name, change, asks) => {
    expect(FreeChat.asks({ ...asked, ...change })).toBe(asks as "free")
  })
})

describe("what the app asks for", () => {
  let home: string | undefined
  afterEach(async () => {
    if (home) await rm(home, { recursive: true, force: true })
  })

  const signedIn = async (send: Fetch) => {
    const values = new Map<string, string>()
    const vault: CredentialVault = {
      available: async () => null,
      get: async (id) => values.get(id) ?? null,
      probe: async (id) => values.get(id) ?? null,
      set: async (id, value) => void values.set(id, value),
      delete: async (id) => void values.delete(id),
    }
    home = await mkdtemp(join(tmpdir(), "rho-free-chat-"))
    const panels = makeRhoPanels({ home, vault, send })

    expect(await panels.freeChat()).toBeNull()
    expect(await panels.freeChatCard()).toBeNull()
    await commitCloudCredential(
      { url: "https://cloud.example.test", email: "a@example.test", token: "synthetic-session", signedInAt: "2026-12-24T00:00:00.000Z" },
      vault,
      home,
    )
    const session = (await readCloudCredential(vault, home))!
    // Signed in, and the key is not there yet.
    expect(await panels.freeChat()).toBeNull()
    await provisionInferenceKey(session, vault, home, async () =>
      Response.json({ id: "key-1", token: key.token, baseUrl: key.baseUrl }),
    )

    return { panels, session }
  }

  test("the newest answer is the one the next request goes by, for this account only", async () => {
    const { panels, session } = await signedIn(replies(Response.json(answer)))

    expect(await panels.freeChat()).toEqual(state)
    expect(FreeChat.known(session.sessionId)).toEqual(state)
    expect(FreeChat.known("someone-else")).toBeUndefined()
    expect(FreeChat.known(undefined)).toBeUndefined()
  })
})
