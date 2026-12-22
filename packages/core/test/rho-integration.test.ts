import { expect } from "bun:test"
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Deferred, Effect, Exit, Fiber } from "effect"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { Bus } from "@opencode/core/bus"
import { Credential } from "@opencode/core/credential"
import { Integration } from "@opencode/core/integration"
import { LayerNode } from "@opencode/util/effect/layer-node"
import type { Fetch } from "../src/rho/device"
import type { CredentialVault } from "../src/rho/credential-vault"
import { provisionInferenceKey } from "../src/rho/inference"
import { registerMachine } from "../src/rho/machine"
import { makeRhoOAuth, VAULT_MARKER } from "../src/rho/oauth"
import { commitCloudCredential, readCloudCredential, readCloudSession } from "../src/rho/session"
import { testEffect } from "./lib/effect"

const it = testEffect(AppNodeBuilder.build(LayerNode.group([Integration.node, Credential.node, Bus.node])))
const integrationID = Integration.ID.make("rhobear")

function vault(): CredentialVault {
  const values = new Map<string, string>()
  return { available: async () => null, get: async (id) => values.get(id) ?? null, probe: async (id) => values.get(id) ?? null,
    set: async (id, value) => { values.set(id, value) }, delete: async (id) => { values.delete(id) } }
}

async function fixture(home: string, store: CredentialVault) {
  await commitCloudCredential({ url: "https://example.test", email: "person@example.test", token: "synthetic-session-secret", signedInAt: "2030-01-01T00:00:00Z" }, store, home)
  const session = await readCloudCredential(store, home)
  if (!session) throw new Error("fixture session missing")
  await provisionInferenceKey(session, store, home, async () => Response.json({ id: "key-1", token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" }))
  return session
}

function registration(home: string, store: CredentialVault, send: Fetch) {
  const oauth = makeRhoOAuth({ home, vault: store, send, label: "Studio" })
  return { ...oauth, integrationID, method: { ...oauth.method, id: Integration.MethodID.make("device") } }
}

it.live("integration removal revokes and clears only the matching RHO account", () => Effect.gen(function* () {
  const home = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "rho-integration-test-"))), (path) => Effect.promise(() => rm(path, { recursive: true, force: true })))
  const store = vault()
  const session = yield* Effect.promise(() => fixture(home, store))
  yield* Effect.promise(() => store.set("rho-session-other", "other-session"))
  yield* Effect.promise(() => store.set("rho-inference-other", "other-key"))
  const calls: string[] = []
  const send: Fetch = async (input, init) => {
    const url = String(input)
    calls.push(`${init?.method} ${url}`)
    if (url.endsWith("/v1/inference/keys/key-1")) return Response.json({ ok: true })
    if (url.endsWith("/v1/auth/devices")) return Response.json({ devices: [{ id: "device-1", current: true }] })
    if (url.endsWith("/v1/auth/devices/device-1")) return Response.json({ ok: true })
    throw new Error("unexpected request")
  }
  const integrations = yield* Integration.Service
  yield* integrations.transform((editor) => editor.method.update(registration(home, store, send)))
  const credentials = yield* Credential.Service
  const marker = yield* credentials.create({
    integrationID,
    value: Credential.OAuth.make({ type: "oauth", methodID: Integration.MethodID.make("device"), access: VAULT_MARKER, refresh: VAULT_MARKER, expires: 0, metadata: { sessionId: session.sessionId } }),
  })
  yield* integrations.connection.remove(marker.id)
  expect(yield* credentials.list(integrationID)).toEqual([])
  expect(readCloudSession(home)).toBeNull()
  expect(yield* Effect.promise(() => store.probe(`rho-session-${session.sessionId}`))).toBeNull()
  expect(yield* Effect.promise(() => store.probe(`rho-inference-${session.sessionId}`))).toBeNull()
  expect(yield* Effect.promise(() => store.probe("rho-session-other"))).toBe("other-session")
  expect(yield* Effect.promise(() => store.probe("rho-inference-other"))).toBe("other-key")
  expect(yield* Effect.promise(() => readdir(home))).not.toContain("inference.json")
  expect(calls).toEqual(["DELETE https://example.test/v1/inference/keys/key-1", "GET https://example.test/v1/auth/devices", "DELETE https://example.test/v1/auth/devices/device-1"])
}))

it.live("integration removal fails visibly and retains RHO credentials when revoke fails", () => Effect.gen(function* () {
  const home = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "rho-integration-test-"))), (path) => Effect.promise(() => rm(path, { recursive: true, force: true })))
  const store = vault()
  const session = yield* Effect.promise(() => fixture(home, store))
  const send: Fetch = async () => new Response(null, { status: 503 })
  const integrations = yield* Integration.Service
  yield* integrations.transform((editor) => editor.method.update(registration(home, store, send)))
  const credentials = yield* Credential.Service
  const marker = yield* credentials.create({ integrationID, value: Credential.OAuth.make({ type: "oauth", methodID: Integration.MethodID.make("device"), access: VAULT_MARKER, refresh: VAULT_MARKER, expires: 0, metadata: { sessionId: session.sessionId } }) })
  const failure = yield* Effect.exit(integrations.connection.remove(marker.id))
  expect(Exit.isFailure(failure)).toBe(true)
  expect((yield* credentials.list(integrationID)).map((credential) => credential.id)).toEqual([marker.id])
  expect(readCloudSession(home)?.sessionId).toBe(session.sessionId)
  expect(yield* Effect.promise(() => store.probe(`rho-session-${session.sessionId}`))).toBe("synthetic-session-secret")
  expect(yield* Effect.promise(() => store.probe(`rho-inference-${session.sessionId}`))).toBe("synthetic-inference-key")
  expect(yield* Effect.promise(() => readdir(home))).toContain("inference.json")
}))

it.live("integration removal retains a matching RHO account when its cloud secret is missing", () => Effect.gen(function* () {
  const home = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "rho-integration-test-"))), (path) => Effect.promise(() => rm(path, { recursive: true, force: true })))
  const store = vault()
  const session = yield* Effect.promise(() => fixture(home, store))
  yield* Effect.promise(() => store.delete(`rho-session-${session.sessionId}`))
  yield* Effect.promise(() => store.set("rho-session-other", "other-session"))
  yield* Effect.promise(() => store.set("rho-inference-other", "other-key"))
  let calls = 0
  const integrations = yield* Integration.Service
  yield* integrations.transform((editor) => editor.method.update(registration(home, store, async () => { calls++; throw new Error("must not revoke without the matching session") })))
  const credentials = yield* Credential.Service
  const marker = yield* credentials.create({ integrationID, value: Credential.OAuth.make({ type: "oauth", methodID: Integration.MethodID.make("device"), access: VAULT_MARKER, refresh: VAULT_MARKER, expires: 0, metadata: { sessionId: session.sessionId } }) })
  const failure = yield* Effect.exit(integrations.connection.remove(marker.id))
  expect(Exit.isFailure(failure)).toBe(true)
  expect((yield* credentials.list(integrationID)).map((credential) => credential.id)).toEqual([marker.id])
  expect(readCloudSession(home)?.sessionId).toBe(session.sessionId)
  expect(yield* Effect.promise(() => readdir(home))).toContain("inference.json")
  expect(yield* Effect.promise(() => store.probe(`rho-inference-${session.sessionId}`))).toBe("synthetic-inference-key")
  expect(yield* Effect.promise(() => store.probe("rho-session-other"))).toBe("other-session")
  expect(yield* Effect.promise(() => store.probe("rho-inference-other"))).toBe("other-key")
  expect(calls).toBe(0)
}))

it.live("integration removal cleans a RHO marker when matching account state is absent", () => Effect.gen(function* () {
  const home = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "rho-integration-test-"))), (path) => Effect.promise(() => rm(path, { recursive: true, force: true })))
  const store = vault()
  const integrations = yield* Integration.Service
  yield* integrations.transform((editor) => editor.method.update(registration(home, store, async () => { throw new Error("absent account must not be revoked") })))
  const credentials = yield* Credential.Service
  const marker = yield* credentials.create({ integrationID, value: Credential.OAuth.make({ type: "oauth", methodID: Integration.MethodID.make("device"), access: VAULT_MARKER, refresh: VAULT_MARKER, expires: 0, metadata: { sessionId: "absent-session" } }) })
  yield* integrations.connection.remove(marker.id)
  expect(yield* credentials.list(integrationID)).toEqual([])
  expect(readCloudSession(home)).toBeNull()
}))

it.live("removing a stale RHO marker leaves the newer account untouched", () => Effect.gen(function* () {
  const home = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "rho-integration-test-"))), (path) => Effect.promise(() => rm(path, { recursive: true, force: true })))
  const store = vault()
  const session = yield* Effect.promise(() => fixture(home, store))
  let calls = 0
  const integrations = yield* Integration.Service
  yield* integrations.transform((editor) => editor.method.update(registration(home, store, async () => { calls++; throw new Error("must not revoke another session") })))
  const credentials = yield* Credential.Service
  const marker = yield* credentials.create({ integrationID, value: Credential.OAuth.make({ type: "oauth", methodID: Integration.MethodID.make("device"), access: VAULT_MARKER, refresh: VAULT_MARKER, expires: 0, metadata: { sessionId: "stale-session" } }) })
  yield* integrations.connection.remove(marker.id)
  expect(yield* credentials.list(integrationID)).toEqual([])
  expect(calls).toBe(0)
  expect(readCloudSession(home)?.sessionId).toBe(session.sessionId)
  expect(yield* Effect.promise(() => store.probe(`rho-session-${session.sessionId}`))).toBe("synthetic-session-secret")
  expect(yield* Effect.promise(() => store.probe(`rho-inference-${session.sessionId}`))).toBe("synthetic-inference-key")
}))

it.live("integration removal preserves marker when cloud locator is absent but matching account state survives", () => Effect.gen(function* () {
  const home = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "rho-integration-test-"))), (path) => Effect.promise(() => rm(path, { recursive: true, force: true })))
  const store = vault()
  const session = yield* Effect.promise(() => fixture(home, store))
  yield* Effect.promise(() => rm(join(home, "cloud.json")))
  let calls = 0
  const integrations = yield* Integration.Service
  yield* integrations.transform((editor) => editor.method.update(registration(home, store, async () => { calls++; throw new Error("must not revoke without locator") })))
  const credentials = yield* Credential.Service
  const marker = yield* credentials.create({ integrationID, value: Credential.OAuth.make({ type: "oauth", methodID: Integration.MethodID.make("device"), access: VAULT_MARKER, refresh: VAULT_MARKER, expires: 0, metadata: { sessionId: session.sessionId } }) })
  const failure = yield* Effect.exit(integrations.connection.remove(marker.id))
  expect(Exit.isFailure(failure)).toBe(true)
  expect((yield* credentials.list(integrationID)).map((row) => row.id)).toEqual([marker.id])
  expect(calls).toBe(0)
  expect(yield* Effect.promise(() => store.probe(`rho-session-${session.sessionId}`))).toBe("synthetic-session-secret")
  expect(yield* Effect.promise(() => store.probe(`rho-inference-${session.sessionId}`))).toBe("synthetic-inference-key")
}))

it.live("integration removal preserves marker when missing cloud locator has only a matching inference secret", () => Effect.gen(function* () {
  const home = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "rho-integration-test-"))), (path) => Effect.promise(() => rm(path, { recursive: true, force: true })))
  const store = vault()
  const session = yield* Effect.promise(() => fixture(home, store))
  yield* Effect.promise(() => rm(join(home, "cloud.json")))
  yield* Effect.promise(() => store.delete(`rho-session-${session.sessionId}`))
  let calls = 0
  const integrations = yield* Integration.Service
  yield* integrations.transform((editor) => editor.method.update(registration(home, store, async () => { calls++; return Response.json({ ok: true }) })))
  const credentials = yield* Credential.Service
  const marker = yield* credentials.create({ integrationID, value: Credential.OAuth.make({ type: "oauth", methodID: Integration.MethodID.make("device"), access: VAULT_MARKER, refresh: VAULT_MARKER, expires: 0, metadata: { sessionId: session.sessionId } }) })
  const failure = yield* Effect.exit(integrations.connection.remove(marker.id))
  expect(Exit.isFailure(failure)).toBe(true)
  expect((yield* credentials.list(integrationID)).map((row) => row.id)).toEqual([marker.id])
  expect(calls).toBe(0)
  expect(yield* Effect.promise(() => store.probe(`rho-inference-${session.sessionId}`))).toBe("synthetic-inference-key")
}))

it.live("integration removal fails closed for a malformed cloud locator", () => Effect.gen(function* () {
  const home = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "rho-integration-test-"))), (path) => Effect.promise(() => rm(path, { recursive: true, force: true })))
  const store = vault()
  yield* Effect.promise(() => writeFile(join(home, "cloud.json"), "not json"))
  let calls = 0
  const integrations = yield* Integration.Service
  yield* integrations.transform((editor) => editor.method.update(registration(home, store, async () => { calls++; return Response.json({ ok: true }) })))
  const credentials = yield* Credential.Service
  const marker = yield* credentials.create({ integrationID, value: Credential.OAuth.make({ type: "oauth", methodID: Integration.MethodID.make("device"), access: VAULT_MARKER, refresh: VAULT_MARKER, expires: 0, metadata: { sessionId: "uncertain-session" } }) })
  const failure = yield* Effect.exit(integrations.connection.remove(marker.id))
  expect(Exit.isFailure(failure)).toBe(true)
  expect((yield* credentials.list(integrationID)).map((row) => row.id)).toEqual([marker.id])
  expect(calls).toBe(0)
}))

// The sign-in races below drive the real Integration.oauth.connect/complete and connection.remove paths with RHO's own
// revoke, persist and retire hooks. Only the device approval is replaced: the callback returns the marker a same-account
// retry returns when it reuses the stored session, so the barrier sits exactly between the sign-in and its marker save.
function retry(home: string, store: CredentialVault, send: Fetch, sessionId: string) {
  const base = registration(home, store, send)
  const marker = Credential.OAuth.make({ type: "oauth", methodID: Integration.MethodID.make("device"), access: VAULT_MARKER, refresh: VAULT_MARKER, expires: 0, metadata: { sessionId } })
  return { ...base, authorize: () => Effect.succeed({ mode: "code" as const, url: "https://example.test/approve", instructions: "Approve", callback: () => Effect.succeed(marker) }) }
}

const revoking = (onKeyDelete?: () => Promise<void>): Fetch => async (input, init) => {
  const url = String(input)
  if (url.endsWith("/v1/inference/keys/key-1")) { await onKeyDelete?.(); return Response.json({ ok: true }) }
  if (url.endsWith("/v1/auth/devices")) return Response.json({ devices: [{ id: "device-1", current: true }] })
  if (url.endsWith("/v1/auth/devices/device-1")) return Response.json({ ok: true })
  throw new Error(`unexpected request ${init?.method} ${url}`)
}

it.live("a sign-in that returns after its session was signed out saves no marker", () => Effect.gen(function* () {
  const home = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "rho-integration-test-"))), (path) => Effect.promise(() => rm(path, { recursive: true, force: true })))
  const store = vault()
  const session = yield* Effect.promise(() => fixture(home, store))
  const integrations = yield* Integration.Service
  const credentials = yield* Credential.Service
  yield* integrations.transform((editor) => editor.method.update(retry(home, store, revoking(), session.sessionId)))
  const marker = yield* credentials.create({ integrationID, value: Credential.OAuth.make({ type: "oauth", methodID: Integration.MethodID.make("device"), access: VAULT_MARKER, refresh: VAULT_MARKER, expires: 0, metadata: { sessionId: session.sessionId } }) })
  const attempt = yield* integrations.oauth.connect({ integrationID, methodID: Integration.MethodID.make("device"), answer: { email: "person@example.test" } })
  yield* integrations.connection.remove(marker.id)
  const saved = yield* Effect.exit(integrations.oauth.complete({ integrationID, attemptID: attempt.attemptID, code: "approved" }))
  expect(Exit.isFailure(saved)).toBe(true)
  expect(yield* credentials.list(integrationID)).toEqual([])
  const status = yield* integrations.oauth.status({ integrationID, attemptID: attempt.attemptID })
  expect(status.status).toBe("failed")
  expect(status.status === "failed" ? status.message : "").toContain("signed out")
}))

it.live("signing out removes the marker a retry saved for the same session", () => Effect.gen(function* () {
  const home = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "rho-integration-test-"))), (path) => Effect.promise(() => rm(path, { recursive: true, force: true })))
  const store = vault()
  const session = yield* Effect.promise(() => fixture(home, store))
  const integrations = yield* Integration.Service
  const credentials = yield* Credential.Service
  yield* integrations.transform((editor) => editor.method.update(retry(home, store, revoking(), session.sessionId)))
  const marker = yield* credentials.create({ integrationID, value: Credential.OAuth.make({ type: "oauth", methodID: Integration.MethodID.make("device"), access: VAULT_MARKER, refresh: VAULT_MARKER, expires: 0, metadata: { sessionId: session.sessionId } }) })
  const unrelated = yield* credentials.create({ integrationID, value: Credential.OAuth.make({ type: "oauth", methodID: Integration.MethodID.make("device"), access: VAULT_MARKER, refresh: VAULT_MARKER, expires: 0, metadata: { sessionId: "another-session" } }) })
  const attempt = yield* integrations.oauth.connect({ integrationID, methodID: Integration.MethodID.make("device"), answer: { email: "person@example.test" } })
  yield* integrations.oauth.complete({ integrationID, attemptID: attempt.attemptID, code: "approved" })
  expect(yield* credentials.list(integrationID)).toHaveLength(3)
  yield* integrations.connection.remove(marker.id)
  expect((yield* credentials.list(integrationID)).map((credential) => credential.id)).toEqual([unrelated.id])
  expect(readCloudSession(home)).toBeNull()
}))

it.live("a sign-in that waits for the account lock during sign-out saves no marker", () => Effect.gen(function* () {
  const home = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "rho-integration-test-"))), (path) => Effect.promise(() => rm(path, { recursive: true, force: true })))
  const store = vault()
  const session = yield* Effect.promise(() => fixture(home, store))
  const deleting = yield* Deferred.make<void>()
  const release = yield* Deferred.make<void>()
  const send = revoking(async () => {
    Effect.runSync(Deferred.succeed(deleting, undefined))
    await Effect.runPromise(Deferred.await(release))
  })
  const integrations = yield* Integration.Service
  const credentials = yield* Credential.Service
  yield* integrations.transform((editor) => editor.method.update(retry(home, store, send, session.sessionId)))
  const marker = yield* credentials.create({ integrationID, value: Credential.OAuth.make({ type: "oauth", methodID: Integration.MethodID.make("device"), access: VAULT_MARKER, refresh: VAULT_MARKER, expires: 0, metadata: { sessionId: session.sessionId } }) })
  const attempt = yield* integrations.oauth.connect({ integrationID, methodID: Integration.MethodID.make("device"), answer: { email: "person@example.test" } })
  const removal = yield* integrations.connection.remove(marker.id).pipe(Effect.forkChild)
  yield* Deferred.await(deleting)
  const saving = yield* integrations.oauth.complete({ integrationID, attemptID: attempt.attemptID, code: "approved" }).pipe(Effect.exit, Effect.forkChild)
  yield* Effect.sleep("300 millis")
  expect(saving.pollUnsafe()).toBeUndefined()
  yield* Deferred.succeed(release, undefined)
  yield* Fiber.join(removal)
  expect(Exit.isFailure(yield* Fiber.join(saving))).toBe(true)
  expect(yield* credentials.list(integrationID)).toEqual([])
}))

it.live("signing out removes this computer from the account before the session ends, and forgets its token", () => Effect.gen(function* () {
  const home = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "rho-integration-test-"))), (path) => Effect.promise(() => rm(path, { recursive: true, force: true })))
  const store = vault()
  const session = yield* Effect.promise(() => fixture(home, store))
  yield* Effect.promise(() => registerMachine(session, store, home, { name: "Studio PC", os: "linux", harnesses: ["openrho"] },
    async () => Response.json({ machine: { id: "m-1", name: "Studio PC" }, token: "rho_mch_synthetic-connector-token" }, { status: 201 })))
  const calls: string[] = []
  const send: Fetch = async (input, init) => {
    const url = String(input)
    calls.push(`${init?.method} ${url}`)
    if (url.endsWith("/v1/machines/m-1")) return Response.json({ ok: true })
    if (url.endsWith("/v1/inference/keys/key-1")) return Response.json({ ok: true })
    if (url.endsWith("/v1/auth/devices")) return Response.json({ devices: [{ id: "device-1", current: true }] })
    if (url.endsWith("/v1/auth/devices/device-1")) return Response.json({ ok: true })
    throw new Error("unexpected request")
  }
  const integrations = yield* Integration.Service
  yield* integrations.transform((editor) => editor.method.update(registration(home, store, send)))
  const credentials = yield* Credential.Service
  const marker = yield* credentials.create({
    integrationID,
    value: Credential.OAuth.make({ type: "oauth", methodID: Integration.MethodID.make("device"), access: VAULT_MARKER, refresh: VAULT_MARKER, expires: 0, metadata: { sessionId: session.sessionId } }),
  })
  yield* integrations.connection.remove(marker.id)
  expect(calls[0]).toBe("DELETE https://example.test/v1/machines/m-1")
  expect(calls.at(-1)).toBe("DELETE https://example.test/v1/auth/devices/device-1")
  expect(yield* Effect.promise(() => store.probe(`rho-machine-${session.sessionId}`))).toBeNull()
  expect(yield* Effect.promise(() => readdir(home))).not.toContain("machine.json")
}))

it.live("a computer the cloud will not remove keeps the sign-in, so signing out can be tried again", () => Effect.gen(function* () {
  const home = yield* Effect.acquireRelease(Effect.promise(() => mkdtemp(join(tmpdir(), "rho-integration-test-"))), (path) => Effect.promise(() => rm(path, { recursive: true, force: true })))
  const store = vault()
  const session = yield* Effect.promise(() => fixture(home, store))
  yield* Effect.promise(() => registerMachine(session, store, home, { name: "Studio PC", os: "linux", harnesses: ["openrho"] },
    async () => Response.json({ machine: { id: "m-1", name: "Studio PC" }, token: "rho_mch_synthetic-connector-token" }, { status: 201 })))
  const send: Fetch = async (input) => (String(input).endsWith("/v1/machines/m-1") ? new Response("", { status: 502 }) : Response.json({ ok: true }))
  const integrations = yield* Integration.Service
  yield* integrations.transform((editor) => editor.method.update(registration(home, store, send)))
  const credentials = yield* Credential.Service
  const marker = yield* credentials.create({
    integrationID,
    value: Credential.OAuth.make({ type: "oauth", methodID: Integration.MethodID.make("device"), access: VAULT_MARKER, refresh: VAULT_MARKER, expires: 0, metadata: { sessionId: session.sessionId } }),
  })
  const exit = yield* Effect.exit(integrations.connection.remove(marker.id))
  expect(Exit.isFailure(exit)).toBe(true)
  expect(readCloudSession(home)?.sessionId).toBe(session.sessionId)
  expect(yield* Effect.promise(() => store.probe(`rho-machine-${session.sessionId}`))).toBe("rho_mch_synthetic-connector-token")
}))
