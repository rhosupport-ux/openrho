import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { CredentialVault } from "../src/rho/credential-vault"
import { completeSignIn } from "../src/rho/login"
import { readCloudCredential } from "../src/rho/session"

const token = "synthetic-session"
const credential = { url: "https://example.test", email: "person@example.test", token, signedInAt: "2030-01-01T00:00:00Z" }
function vault(): CredentialVault {
  const values = new Map<string, string>()
  return {
    available: async () => null,
    get: async (account) => values.get(account) ?? null,
    probe: async (account) => values.get(account) ?? null,
    set: async (account, value) => { values.set(account, value) },
    delete: async (account) => { values.delete(account) },
  }
}

test("keeps a phone-approved session only in the system vault", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-login-test-"))
  try {
    const store = vault()
    const revoke = async () => { throw new Error("must not revoke a kept session") }
    expect(await completeSignIn(credential, store, home, revoke)).toEqual({ result: "kept" })
    expect((await readCloudCredential(store, home))?.token).toBe(token)
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("ends a newly issued session if another sign-in won the race", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-login-test-"))
  try {
    const store = vault()
    const calls: string[] = []
    const revoke = async (_url: string, value: string) => { calls.push(value); return true }
    await completeSignIn(credential, store, home, revoke)
    expect(await completeSignIn({ ...credential, token: "second-session" }, store, home, revoke)).toMatchObject({ result: "present", ended: true })
    expect(calls).toEqual(["second-session"])
    expect((await readCloudCredential(store, home))?.token).toBe(token)
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("reports whether an unkept session was ended after store failure", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-login-test-"))
  try {
    const store = vault()
    store.set = async () => { throw new Error("unavailable") }
    expect(await completeSignIn(credential, store, home, async () => false)).toEqual({ result: "failed", ended: false, pending: false })
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("does not ask for phone approval when secure storage is unavailable", async () => {
  const { beginSignIn } = await import("../src/rho/login")
  const store = vault()
  store.available = async () => "locked"
  let requests = 0
  await expect(beginSignIn("https://example.test", { email: "person@example.test", label: "Studio", client: "rho" }, store, async () => {
    requests++
    return Response.json({})
  })).rejects.toThrow("locked")
  expect(requests).toBe(0)
})
