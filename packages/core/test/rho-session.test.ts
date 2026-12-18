import { afterEach, expect, test } from "bun:test"
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { CredentialVault } from "../src/rho/credential-vault"
import { commitCloudCredential, forgetCloudCredential, readCloudCredential, readCloudSession } from "../src/rho/session"

const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { force: true, recursive: true }) })
const fresh = async () => { const root = await mkdtemp(join(tmpdir(), "rho-session-test-")); roots.push(root); return root }
const memoryVault = (): CredentialVault => {
  const values = new Map<string, string>()
  return {
    available: async () => null,
    get: async (account) => values.get(account) ?? null,
    probe: async (account) => values.get(account) ?? null,
    set: async (account, value) => { values.set(account, value) },
    delete: async (account) => { values.delete(account) },
  }
}
const credential = { url: "https://example.test", email: "person@example.test", token: "synthetic-session-secret", signedInAt: "2030-01-01T00:00:00Z" }

test("stores the session secret in the vault, never in the account file", async () => {
  const home = await fresh()
  const vault = memoryVault()
  expect(await commitCloudCredential(credential, vault, home)).toEqual({ result: "kept" })
  expect((await readCloudCredential(vault, home))?.token).toBe(credential.token)
  for (const file of await readdir(home, { withFileTypes: true })) {
    if (file.isFile()) expect(await readFile(join(home, file.name), "utf8")).not.toContain(credential.token)
  }
})

test("concurrent sign-ins keep only one account and stale logout cannot remove it", async () => {
  const home = await fresh()
  const vault = memoryVault()
  const outcomes = await Promise.all([commitCloudCredential(credential, vault, home), commitCloudCredential(credential, vault, home)])
  expect(outcomes.map((item) => item.result).sort()).toEqual(["kept", "present"])
  expect((await forgetCloudCredential("older-session", vault, home)).removed).toBe(false)
  expect(readCloudSession(home)).not.toBeNull()
})

test("rejects unsafe account addresses before storing a secret", async () => {
  const home = await fresh()
  const vault = memoryVault()
  await expect(commitCloudCredential({ ...credential, url: "http://remote.example.test" }, vault, home)).rejects.toThrow()
  expect(readCloudSession(home)).toBeNull()
})

test("keeps a cleanup locator when a failed vault write cannot be rolled back", async () => {
  const home = await fresh()
  const vault = memoryVault()
  vault.set = async () => { throw new Error("store unavailable") }
  vault.delete = async () => { throw new Error("store locked") }
  await expect(commitCloudCredential(credential, vault, home)).rejects.toMatchObject({ pending: true })
  expect(readCloudSession(home)).toBeNull()
  const pending = await readFile(join(home, "cloud-pending.json"), "utf8")
  expect(pending).toContain("rho-session-")
  expect(pending).not.toContain(credential.token)
})

test("journals an unkept session so a later cleanup can end it", async () => {
  const { queueCloudCleanup, pendingCloudCleanup, settleCloudPending } = await import("../src/rho/session")
  const home = await fresh()
  const vault = memoryVault()
  await queueCloudCleanup(credential, vault, home)
  expect(readCloudSession(home)).toBeNull()
  expect(pendingCloudCleanup(home)).toBe(1)
  const ended: string[] = []
  expect(await settleCloudPending(vault, home, async (_url, token) => { ended.push(token); return true })).toEqual({ storeEntries: 0, unrevoked: 0 })
  expect(ended).toEqual([credential.token])
})
