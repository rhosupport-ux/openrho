import type { Fetch } from "../src/rho/device"
import { expect, test } from "bun:test"
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { CredentialVault } from "../src/rho/credential-vault"
import { forgetMachine, forgetMachineLocally, readMachine, registerMachine } from "../src/rho/machine"

const session = { url: "https://example.test", sessionId: "session-1", token: "synthetic-session" }
const info = { name: "Studio PC", os: "linux", harnesses: ["openrho"] }
const TOKEN = "rho_mch_synthetic-connector-token"
function vault(): CredentialVault & { values: Map<string, string> } {
  const values = new Map<string, string>()
  return { values, available: async () => null, get: async (id) => values.get(id) ?? null, probe: async (id) => values.get(id) ?? null,
    set: async (id, value) => { values.set(id, value) }, delete: async (id) => { values.delete(id) } }
}
const made = (id = "m-1") => Response.json({ machine: { id, name: "Studio PC", os: "linux", harnesses: ["openrho"] }, token: TOKEN }, { status: 201 })

async function inHome(fn: (home: string) => Promise<void>) {
  const home = await mkdtemp(join(tmpdir(), "rho-machine-test-"))
  try { await fn(home) } finally { await rm(home, { recursive: true, force: true }) }
}

async function noTokenInFiles(home: string) {
  for (const file of await readdir(home, { withFileTypes: true, recursive: true })) {
    if (file.isFile()) expect(await readFile(join(file.parentPath, file.name), "utf8")).not.toContain(TOKEN)
  }
}

test("registers this computer once with the account session and reuses it on later starts", () => inHome(async (home) => {
  const store = vault()
  const calls: string[] = []
  const send: Fetch = async (url, init) => {
    calls.push(`${init?.method} ${url}`)
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer synthetic-session")
    expect(JSON.parse(String(init?.body))).toEqual(info)
    return made()
  }
  const one = await registerMachine(session, store, home, info, send)
  const two = await registerMachine(session, store, home, info, send)
  expect(one).toEqual({ id: "m-1", name: "Studio PC", token: TOKEN })
  expect(two).toEqual(one)
  expect(calls).toEqual(["POST https://example.test/v1/machines"])
  expect(readMachine(session, home)).toEqual({ sessionId: "session-1", url: "https://example.test", id: "m-1", name: "Studio PC" })
}))

test("the connector token lives only in the credential store, never in a file", () => inHome(async (home) => {
  const store = vault()
  await registerMachine(session, store, home, info, async () => made())
  expect(store.values.get("rho-machine-session-1")).toBe(TOKEN)
  await noTokenInFiles(home)
}))

test("a token the store cannot keep is removed from the account again and nothing is kept", () => inHome(async (home) => {
  const store = vault()
  store.set = async () => { throw new Error("store locked") }
  const calls: string[] = []
  const send: Fetch = async (url, init) => {
    calls.push(`${init?.method} ${url}`)
    return init?.method === "POST" ? made() : Response.json({ ok: true })
  }
  await expect(registerMachine(session, store, home, info, send)).rejects.toThrow("store locked")
  expect(calls).toEqual(["POST https://example.test/v1/machines", "DELETE https://example.test/v1/machines/m-1"])
  expect(readMachine(session, home)).toBeNull()
  expect(await readdir(home)).not.toContain("machine-pending.json")
  await noTokenInFiles(home)
}))

test("a lost registration answer is not retried blindly: the next start registers again and says an extra entry may be left", () => inHome(async (home) => {
  const store = vault()
  let posts = 0
  const lost: Fetch = async () => { posts++; throw new TypeError("fetch failed") }
  await expect(registerMachine(session, store, home, info, lost)).rejects.toThrow()
  expect(readMachine(session, home)).toBeNull()
  const again = await registerMachine(session, store, home, info, async () => { posts++; return made("m-2") })
  expect(again.id).toBe("m-2")
  expect(again.unconfirmed).toBe("Studio PC")
  expect(posts).toBe(2)
}))

test("a refused registration (409 too many computers) keeps nothing and says why", () => inHome(async (home) => {
  const store = vault()
  const send: Fetch = async () => Response.json({ error: "too_many_machines" }, { status: 409 })
  await expect(registerMachine(session, store, home, info, send)).rejects.toThrow("too_many_machines")
  expect(readMachine(session, home)).toBeNull()
  expect(await readdir(home)).not.toContain("machine-pending.json")
}))

test("forgetting removes the computer from the account, then the token and the record", () => inHome(async (home) => {
  const store = vault()
  await registerMachine(session, store, home, info, async () => made())
  const calls: string[] = []
  const send: Fetch = async (url, init) => {
    calls.push(`${init?.method} ${url}`)
    expect(new Headers(init?.headers).get("authorization")).toBe("Bearer synthetic-session")
    return Response.json({ ok: true })
  }
  expect(await forgetMachine(session, store, home, send)).toBe(true)
  expect(calls).toEqual(["DELETE https://example.test/v1/machines/m-1"])
  expect(store.values.has("rho-machine-session-1")).toBe(false)
  expect(readMachine(session, home)).toBeNull()
}))

test("a computer the account already removed (404) is forgotten too", () => inHome(async (home) => {
  const store = vault()
  await registerMachine(session, store, home, info, async () => made())
  expect(await forgetMachine(session, store, home, async () => Response.json({ error: "machine_not_found" }, { status: 404 }))).toBe(true)
  expect(readMachine(session, home)).toBeNull()
}))

test("a delete the cloud does not confirm keeps the token and the record for a retry", () => inHome(async (home) => {
  const store = vault()
  await registerMachine(session, store, home, info, async () => made())
  expect(await forgetMachine(session, store, home, async () => new Response("", { status: 502 }))).toBe(false)
  expect(store.values.get("rho-machine-session-1")).toBe(TOKEN)
  expect(readMachine(session, home)?.id).toBe("m-1")
}))

test("forgetting with nothing registered is done without calling the cloud", () => inHome(async (home) => {
  let called = false
  expect(await forgetMachine(session, vault(), home, async () => { called = true; return Response.json({}) })).toBe(true)
  expect(called).toBe(false)
}))

test("a computer removed from the phone is forgotten locally without a cloud call", () => inHome(async (home) => {
  const store = vault()
  await registerMachine(session, store, home, info, async () => made())
  expect(await forgetMachineLocally(session, store, home)).toBe(true)
  expect(store.values.size).toBe(0)
  expect(readMachine(session, home)).toBeNull()
}))

test("a record that belongs to another session is never used", () => inHome(async (home) => {
  await writeFile(join(home, "machine.json"), JSON.stringify({ sessionId: "other", url: "https://example.test", id: "m-9", name: "x" }))
  expect(() => readMachine(session, home)).toThrow()
}))
