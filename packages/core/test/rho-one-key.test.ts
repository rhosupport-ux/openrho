import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { CredentialVault } from "../src/rho/credential-vault"
import type { Fetch } from "../src/rho/device"
import { makeRhoPanels } from "../src/rho/panels"
import { commitCloudCredential } from "../src/rho/session"

const SECRET = "sk-synthetic-never-told-again"

const LIST = {
  mode: "byo",
  fee: { freeCallsPerMonth: 10_000, perThousandCallsUsd: 0.5 },
  providers: [
    { id: "openai", label: "OpenAI", live: true, host: "api.openai.com", status: "saved", last4: "1111" },
    { id: "groq", label: "Groq", live: true, host: "api.groq.com", status: "not_saved" },
    { id: "old", label: "Kept without a proof", status: "not_saved" },
  ],
}

/** Signed in at a cloud that answers as `answer` says; every request is kept. */
async function signedIn(answer: (method: string, path: string) => Response) {
  const values = new Map<string, string>()
  const vault: CredentialVault = {
    available: async () => null,
    get: async (id) => values.get(id) ?? null,
    probe: async (id) => values.get(id) ?? null,
    set: async (id, value) => void values.set(id, value),
    delete: async (id) => void values.delete(id),
  }
  const home = await mkdtemp(join(tmpdir(), "rho-one-key-"))
  const asked: { method: string; path: string; body?: string }[] = []
  const send: Fetch = async (input, init) => {
    const { pathname: path } = new URL(String(input))
    const method = init?.method ?? "GET"
    asked.push({ method, path, ...(init?.body ? { body: String(init.body) } : {}) })
    return answer(method, path)
  }
  await commitCloudCredential(
    {
      url: "https://cloud.example.test",
      email: "a@example.test",
      token: "synthetic-session",
      signedInAt: "2026-12-24T00:00:00.000Z",
    },
    vault,
    home,
  )
  return {
    panels: makeRhoPanels({ home, vault, send }),
    asked,
    [Symbol.asyncDispose]: () => rm(home, { recursive: true, force: true }),
  }
}

test("tells which keys are in, what a call costs, and only the providers the cloud proves", async () => {
  await using at = await signedIn(() => Response.json(LIST))
  expect(await at.panels.oneKey()).toEqual({
    account: expect.stringMatching(/^[0-9a-f]{32}$/),
    // Of the same sign-in as the id, so a page never names one account and sends to another.
    email: "a@example.test",
    readable: true,
    fee: LIST.fee,
    providers: [
      { id: "openai", name: "OpenAI", host: "api.openai.com", joined: true, tail: "1111" },
      { id: "groq", name: "Groq", host: "api.groq.com", joined: false },
    ],
  })
})

test("a cloud that does not tell its terms offers nothing", async () => {
  await using at = await signedIn(() => Response.json({ ...LIST, fee: undefined }))
  expect(await at.panels.oneKey()).toMatchObject({ readable: false, fee: null, providers: [] })
})

test("a key goes out once, only into the account it was agreed for", async () => {
  await using at = await signedIn((method) => Response.json(method === "GET" ? LIST : { ok: true }))
  const account = (await at.panels.oneKey())!.account
  at.asked.length = 0
  expect(await at.panels.joinOneKey("0".repeat(32), "groq", SECRET)).toEqual({ result: "other account" })
  expect(await at.panels.leaveOneKey("0".repeat(32), "groq")).toEqual({ out: false })
  expect(at.asked).toEqual([])
  expect(await at.panels.joinOneKey(account, "groq", SECRET)).toEqual({ result: "in" })
  expect(at.asked).toEqual([
    { method: "POST", path: "/v1/account/model-keys", body: JSON.stringify({ provider: "groq", key: SECRET }) },
  ])
})

test("a refused key and one nobody could prove are told apart, and no answer or error carries the key", async () => {
  for (const [status, code, result] of [
    [400, "key_refused", "refused"],
    [502, "key_check_failed", "unproven"],
  ] as const) {
    await using at = await signedIn((method) =>
      method === "GET" ? Response.json(LIST) : Response.json({ error: code, message: `echo ${SECRET}` }, { status }),
    )
    const account = (await at.panels.oneKey())!.account
    expect(await at.panels.joinOneKey(account, "groq", SECRET)).toEqual({ result })
  }
  await using down = await signedIn((method) =>
    method === "GET" ? Response.json(LIST) : Response.json({ error: `echo ${SECRET}` }, { status: 500 }),
  )
  const account = (await down.panels.oneKey())!.account
  const failed = await down.panels.joinOneKey(account, "groq", SECRET).catch((error: unknown) => String(error))
  expect(failed).toContain("HTTP 500")
  expect(failed).not.toContain(SECRET)
})

test("taking one out: gone already is out, a failure is told", async () => {
  for (const [status, out] of [
    [200, true],
    [404, true],
    [500, undefined],
  ] as const) {
    await using at = await signedIn((method) =>
      method === "GET" ? Response.json(LIST) : Response.json({}, { status }),
    )
    const account = (await at.panels.oneKey())!.account
    const answer = at.panels.leaveOneKey(account, "openai")
    if (out) expect(await answer).toEqual({ out: true })
    else await expect(answer).rejects.toThrow("HTTP 500")
    expect(at.asked.at(-1)).toEqual({ method: "DELETE", path: "/v1/account/model-keys/openai" })
  }
})
