import type { Fetch } from "../src/rho/device"
import { expect, test } from "bun:test"
import { mkdtemp, readFile, readdir, rm, utimes, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { CredentialVault } from "../src/rho/credential-vault"
import { provisionInferenceKey } from "../src/rho/inference"

const session = { url: "https://example.test", sessionId: "session-1", token: "synthetic-session" }
function vault(): CredentialVault {
  const values = new Map<string, string>()
  return { available: async () => null, get: async (id) => values.get(id) ?? null, probe: async (id) => values.get(id) ?? null,
    set: async (id, value) => { values.set(id, value) }, delete: async (id) => { values.delete(id) } }
}

test("stores the inference key in the vault and reuses it on later calls", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-inference-test-"))
  try {
    const store = vault()
    let minted = 0
    const send: Fetch = async (_url, init) => {
      expect(init?.method).toBe("POST")
      minted++
      return Response.json({ id: "key-1", token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" })
    }
    const one = await provisionInferenceKey(session, store, home, send)
    const two = await provisionInferenceKey(session, store, home, send)
    expect(one).toEqual({ token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" })
    expect(two).toEqual(one)
    expect(minted).toBe(1)
    for (const file of await readdir(home, { withFileTypes: true })) {
      if (file.isFile()) expect(await readFile(join(home, file.name), "utf8")).not.toContain("synthetic-inference-key")
    }
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("an ambiguous creation blocks another mint and preserves the recovery record", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-inference-test-"))
  try {
    const store = vault()
    let calls = 0
    const send: Fetch = async () => { calls++; throw new TypeError("connection lost") }
    await expect(provisionInferenceKey(session, store, home, send)).rejects.toThrow()
    await expect(provisionInferenceKey(session, store, home, send)).rejects.toThrow(/pending/i)
    expect(calls).toBe(1)
    expect(await readFile(join(home, "inference-pending.json"), "utf8")).not.toContain(session.token)
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("a refusal made no key, so the next sign-in may ask again", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-inference-test-"))
  try {
    const store = vault()
    const answers = [
      () => Response.json({ error: "too_many_api_keys" }, { status: 409 }),
      () => Response.json({ id: "key-1", token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" }),
    ]
    const send: Fetch = async () => answers.shift()!()
    await expect(provisionInferenceKey(session, store, home, send)).rejects.toThrow("HTTP 409")
    expect(await readdir(home)).not.toContain("inference-pending.json")
    expect((await provisionInferenceKey(session, store, home, send)).token).toBe("synthetic-inference-key")
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("a server error leaves the creation in doubt", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-inference-test-"))
  try {
    const send: Fetch = async () => new Response(null, { status: 502 })
    await expect(provisionInferenceKey(session, vault(), home, send)).rejects.toThrow("HTTP 502")
    expect(await readdir(home)).toContain("inference-pending.json")
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("a creation the cloud never lists stops blocking sign-in once its request is long over", async () => {
  const { recoverPendingInferenceKey } = await import("../src/rho/inference")
  const home = await mkdtemp(join(tmpdir(), "rho-inference-test-"))
  try {
    const path = join(home, "inference-pending.json")
    await writeFile(path, JSON.stringify({ sessionId: session.sessionId, url: session.url, label: "rho-unique" }))
    const old = new Date(Date.now() - 5 * 60_000)
    await utimes(path, old, old)
    expect(await recoverPendingInferenceKey(session, vault(), home, async () => new Response(null, { status: 500 }))).toBe("pending")
    expect(await recoverPendingInferenceKey(session, vault(), home, async () => Response.json({ keys: [{ id: "other", label: "personal" }] }))).toBe("cleared")
    expect(await readdir(home)).not.toContain("inference-pending.json")
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("concurrent requests mint once", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-inference-test-"))
  try {
    const store = vault()
    let calls = 0
    const send: Fetch = async () => { calls++; return Response.json({ id: "key-1", token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" }) }
    await Promise.all([provisionInferenceKey(session, store, home, send), provisionInferenceKey(session, store, home, send)])
    expect(calls).toBe(1)
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("revokes the new key if the vault rejects it", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-inference-test-"))
  try {
    const store = vault()
    store.set = async () => { throw new Error("locked") }
    const methods: string[] = []
    const send: Fetch = async (_url, init) => {
      methods.push(String(init?.method))
      return init?.method === "POST"
        ? Response.json({ id: "key-1", token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" })
        : Response.json({ ok: true })
    }
    await expect(provisionInferenceKey(session, store, home, send)).rejects.toThrow("locked")
    expect(methods).toEqual(["POST", "DELETE"])
    expect(await readdir(home)).not.toContain("inference-pending.json")
  } finally { await rm(home, { recursive: true, force: true }) }
})


test("recovers an interrupted journal cleanup after a key was safely committed", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-inference-test-"))
  try {
    const store = vault()
    let calls = 0
    const send: Fetch = async () => { calls++; return Response.json({ id: "key-1", token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" }) }
    await provisionInferenceKey(session, store, home, send)
    await writeFile(join(home, "inference-pending.json"), JSON.stringify({ sessionId: session.sessionId, url: session.url, id: "key-1", label: "rho-test" }))
    const resumed = await provisionInferenceKey(session, store, home, send)
    expect(resumed.token).toBe("synthetic-inference-key")
    expect(calls).toBe(1)
    expect(await readdir(home)).not.toContain("inference-pending.json")
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("refuses a malformed pending journal without minting", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-inference-test-"))
  try {
    await writeFile(join(home, "inference-pending.json"), "null")
    let calls = 0
    const send: Fetch = async () => { calls++; return Response.json({}) }
    await expect(provisionInferenceKey(session, vault(), home, send)).rejects.toThrow(/pending/i)
    expect(calls).toBe(0)
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("recovers an ambiguous creation by its unique label and revokes the matching key", async () => {
  const { recoverPendingInferenceKey } = await import("../src/rho/inference")
  const home = await mkdtemp(join(tmpdir(), "rho-inference-test-"))
  try {
    const store = vault()
    await writeFile(join(home, "inference-pending.json"), JSON.stringify({ sessionId: session.sessionId, url: session.url, label: "rho-unique" }))
    const calls: string[] = []
    const send: Fetch = async (input, init) => {
      calls.push(`${init?.method} ${String(input)}`)
      return init?.method === "GET"
        ? Response.json({ keys: [{ id: "key-1", label: "rho-unique" }, { id: "other", label: "personal" }] })
        : Response.json({ ok: true })
    }
    expect(await recoverPendingInferenceKey(session, store, home, send)).toBe("cleared")
    expect(calls).toEqual(["GET https://example.test/v1/inference/keys", "DELETE https://example.test/v1/inference/keys/key-1"])
    expect(await readdir(home)).not.toContain("inference-pending.json")
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("keeps recovery pending if the cloud does not yet list the key", async () => {
  const { recoverPendingInferenceKey } = await import("../src/rho/inference")
  const home = await mkdtemp(join(tmpdir(), "rho-inference-test-"))
  try {
    await writeFile(join(home, "inference-pending.json"), JSON.stringify({ sessionId: session.sessionId, url: session.url, label: "rho-unique" }))
    expect(await recoverPendingInferenceKey(session, vault(), home, async () => Response.json({ keys: [] }))).toBe("pending")
    expect(await readdir(home)).toContain("inference-pending.json")
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("recovery never revokes a key with a committed local record", async () => {
  const { recoverPendingInferenceKey } = await import("../src/rho/inference")
  const home = await mkdtemp(join(tmpdir(), "rho-inference-test-"))
  try {
    await writeFile(join(home, "inference-pending.json"), JSON.stringify({ sessionId: session.sessionId, url: session.url, label: "rho-unique", id: "key-1" }))
    await writeFile(join(home, "inference.json"), JSON.stringify({ sessionId: session.sessionId, url: session.url, id: "key-1" }))
    let calls = 0
    expect(await recoverPendingInferenceKey(session, vault(), home, async () => { calls++; return Response.json({}) })).toBe("pending")
    expect(calls).toBe(0)
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("removes a stored inference key only after cloud revocation and vault deletion", async () => {
  const { forgetInferenceKey } = await import("../src/rho/inference")
  const home = await mkdtemp(join(tmpdir(), "rho-inference-test-"))
  try {
    const store = vault()
    const send: Fetch = async (_url, init) => init?.method === "POST"
      ? Response.json({ id: "key-1", token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" })
      : Response.json({ ok: true })
    await provisionInferenceKey(session, store, home, send)
    expect(await forgetInferenceKey(session, store, home, async () => new Response(null, { status: 503 }))).toBe(false)
    expect(await readdir(home)).toContain("inference.json")
    expect(await forgetInferenceKey(session, store, home, send)).toBe(true)
    expect(await readdir(home)).not.toContain("inference.json")
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("does not claim cleanup if the key record is missing but the vault still has a secret", async () => {
  const { forgetInferenceKey } = await import("../src/rho/inference")
  const home = await mkdtemp(join(tmpdir(), "rho-inference-test-"))
  try {
    const store = vault()
    await store.set("rho-inference-session-1", "synthetic-inference-key")
    expect(await forgetInferenceKey(session, store, home)).toBe(false)
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("reads an existing key without ever creating one", async () => {
  const { readInferenceKey } = await import("../src/rho/inference")
  const home = await mkdtemp(join(tmpdir(), "rho-inference-test-"))
  try {
    const store = vault()
    expect(await readInferenceKey(session, store, home)).toBeNull()
    await provisionInferenceKey(session, store, home, async () => Response.json({ id: "key-1", token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" }))
    expect(await readInferenceKey(session, store, home)).toEqual({ token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" })
  } finally { await rm(home, { recursive: true, force: true }) }
})


test.each([
  ["ambiguous", async () => Response.json({ keys: [{ id: "key-1", label: "rho-unique" }, { id: "key-2", label: "rho-unique" }] })],
  ["failed", async () => new Response(null, { status: 503 })],
] as const)("keeps the pending cleanup record after an %s key listing", async (_name, send) => {
  const { recoverPendingInferenceKey } = await import("../src/rho/inference")
  const home = await mkdtemp(join(tmpdir(), "rho-inference-test-"))
  try {
    await writeFile(join(home, "inference-pending.json"), JSON.stringify({ sessionId: session.sessionId, url: session.url, label: "rho-unique" }))
    expect(await recoverPendingInferenceKey(session, vault(), home, send)).toBe("pending")
    expect(await readFile(join(home, "inference-pending.json"), "utf8")).toContain("rho-unique")
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("a phone-approved session's refused mark, then its plain key, leaves nothing pending and no mark in the record", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-inference-test-"))
  try {
    const send: Fetch = async (_url, init) =>
      JSON.parse(String(init?.body)).client
        ? Response.json({ error: "openrho_key_from_rho_only" }, { status: 403 })
        : Response.json({ id: "key-1", token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" })
    expect((await provisionInferenceKey(session, vault(), home, send)).token).toBe("synthetic-inference-key")
    expect(await readdir(home)).not.toContain("inference-pending.json")
    expect(JSON.parse(await readFile(join(home, "inference.json"), "utf8"))).not.toHaveProperty("client")
  } finally { await rm(home, { recursive: true, force: true }) }
})
