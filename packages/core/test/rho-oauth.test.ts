import { expect, test } from "bun:test"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect, Fiber } from "effect"
import { Credential } from "../src/credential"
import { Integration } from "../src/integration"
import type { CredentialVault } from "../src/rho/credential-vault"
import type { Fetch } from "../src/rho/device"
import { provisionInferenceKey } from "../src/rho/inference"
import { makeRhoBrowserOAuth, makeRhoOAuth, VAULT_MARKER } from "../src/rho/oauth"
import { commitCloudCredential, readCloudCredential, readCloudSession } from "../src/rho/session"
import { runLockWorker, waitForFile } from "./fixture/lock-worker"
import { rhoFileVault } from "./fixture/rho-file-vault"

function vault(): CredentialVault {
  const values = new Map<string, string>()
  return { available: async () => null, get: async (id) => values.get(id) ?? null, probe: async (id) => values.get(id) ?? null,
    set: async (id, value) => { values.set(id, value) }, delete: async (id) => { values.delete(id) } }
}

test("phone approval stores both credentials securely and returns only a vault reference", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-oauth-test-"))
  try {
    let now = Date.parse("2030-01-01T00:00:00Z")
    const store = vault()
    const send = async (input: string | URL | Request) => {
      const url = String(input)
      if (url.endsWith("/v1/auth/device/start")) return Response.json({ code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:01:00Z" })
      if (url.endsWith("/v1/auth/device/poll")) return Response.json({ status: "approved", token: "synthetic-session-secret" })
      if (url.endsWith("/v1/inference/keys")) return Response.json({ id: "key-1", token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" })
      throw new Error("unexpected request")
    }
    const oauth = makeRhoOAuth({ home, vault: store, send, now: () => now, sleep: async (ms) => { now += ms }, label: "Studio" })
    const attempt = await Effect.runPromise(Effect.scoped(oauth.authorize({ cloud: "https://example.test", email: "person@example.test" })))
    expect(attempt.instructions).toContain("ABCD-2345")
    expect(attempt.instructions).toContain("OpenRho")
    if (attempt.mode !== "auto") throw new Error("expected auto")
    const credential = await Effect.runPromise(attempt.callback)
    expect(credential.type).toBe("oauth")
    expect(JSON.stringify(credential)).not.toContain("synthetic-session-secret")
    expect(JSON.stringify(credential)).not.toContain("synthetic-inference-key")
  } finally { await rm(home, { recursive: true, force: true }) }
})


test("cancelling while waiting stops further approval polls", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-oauth-test-"))
  try {
    let release!: () => void
    let markSleeping!: () => void
    const sleeping = new Promise<void>((resolve) => { markSleeping = resolve })
    const gate = new Promise<void>((resolve) => { release = resolve })
    let polls = 0
    const oauth = makeRhoOAuth({ home, vault: vault(), label: "Studio", now: () => Date.parse("2030-01-01T00:00:00Z"), sleep: async () => { markSleeping(); await gate },
      send: async (input) => {
        if (String(input).endsWith("/v1/auth/device/start")) return Response.json({ code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:01:00Z" })
        polls++
        return Response.json({ status: "pending" })
      },
    })
    const attempt = await Effect.runPromise(Effect.scoped(oauth.authorize({ cloud: "https://example.test", email: "person@example.test" })))
    if (attempt.mode !== "auto") throw new Error("expected auto")
    const fiber = Effect.runFork(attempt.callback)
    await sleeping
    const stopped = Effect.runPromise(Fiber.interrupt(fiber))
    await stopped
    release()
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(polls).toBe(0)
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("cancelling during an approval response ends the newly issued session", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-oauth-test-"))
  try {
    let release!: () => void
    let markPolling!: () => void
    let markRevoked!: () => void
    const polling = new Promise<void>((resolve) => { markPolling = resolve })
    const gate = new Promise<void>((resolve) => { release = resolve })
    const revoked = new Promise<void>((resolve) => { markRevoked = resolve })
    let now = Date.parse("2030-01-01T00:00:00Z")
    const oauth = makeRhoOAuth({ home, vault: vault(), label: "Studio", now: () => now, sleep: async (ms) => { now += ms },
      send: async (input, init) => {
        const url = String(input)
        if (url.endsWith("/v1/auth/device/start")) return Response.json({ code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:01:00Z" })
        if (url.endsWith("/v1/auth/device/poll")) { markPolling(); await gate; return Response.json({ status: "approved", token: "synthetic-session-secret" }) }
        if (url.endsWith("/v1/auth/devices") && init?.method === "GET") return Response.json({ devices: [{ id: "device-1", current: true }] })
        if (url.endsWith("/v1/auth/devices/device-1") && init?.method === "DELETE") { markRevoked(); return Response.json({ ok: true }) }
        throw new Error("unexpected request")
      },
    })
    const attempt = await Effect.runPromise(Effect.scoped(oauth.authorize({ cloud: "https://example.test", email: "person@example.test" })))
    if (attempt.mode !== "auto") throw new Error("expected auto")
    const fiber = Effect.runFork(attempt.callback)
    await polling
    await Effect.runPromise(Fiber.interrupt(fiber))
    release()
    await Promise.race([revoked, new Promise((_, reject) => setTimeout(() => reject(new Error("session was not revoked")), 1000))])
    const { readCloudSession } = await import("../src/rho/session")
    expect(readCloudSession(home)).toBeNull()
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("cancellation journals an approved session if the cloud cannot revoke it", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-oauth-test-"))
  try {
    let release!: () => void
    let markPolling!: () => void
    const polling = new Promise<void>((resolve) => { markPolling = resolve })
    const gate = new Promise<void>((resolve) => { release = resolve })
    let now = Date.parse("2030-01-01T00:00:00Z")
    const store = vault()
    const oauth = makeRhoOAuth({ home, vault: store, label: "Studio", now: () => now, sleep: async (ms) => { now += ms },
      send: async (input) => {
        const url = String(input)
        if (url.endsWith("/v1/auth/device/start")) return Response.json({ code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:01:00Z" })
        if (url.endsWith("/v1/auth/device/poll")) { markPolling(); await gate; return Response.json({ status: "approved", token: "synthetic-session-secret" }) }
        if (url.endsWith("/v1/auth/devices")) return new Response(null, { status: 503 })
        throw new Error("unexpected request")
      },
    })
    const attempt = await Effect.runPromise(Effect.scoped(oauth.authorize({ cloud: "https://example.test", email: "person@example.test" })))
    if (attempt.mode !== "auto") throw new Error("expected auto")
    const fiber = Effect.runFork(attempt.callback)
    await polling
    await Effect.runPromise(Fiber.interrupt(fiber))
    release()
    await new Promise((resolve) => setTimeout(resolve, 20))
    const { pendingCloudCleanup, settleCloudPending } = await import("../src/rho/session")
    expect(pendingCloudCleanup(home)).toBe(1)
    const ended: string[] = []
    await settleCloudPending(store, home, async (_url, token) => { ended.push(token); return true })
    expect(ended).toEqual(["synthetic-session-secret"])
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("signs in to the RHOBEAR cloud when no account server is given", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-oauth-test-"))
  try {
    const seen: string[] = []
    const send = async (input: string | URL | Request) => {
      seen.push(String(input))
      return Response.json({ code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:01:00Z" })
    }
    const oauth = makeRhoOAuth({ home, vault: vault(), send, label: "Studio" })
    const field = oauth.method.form?.find((item) => item.key === "cloud")
    expect(field && "default" in field ? field.default : undefined).toBe("https://api.rhobear.ai")
    const attempt = await Effect.runPromise(Effect.scoped(oauth.authorize({ email: "person@example.test" })))
    expect(attempt.url).toBe("https://api.rhobear.ai")
    expect(seen[0]).toBe("https://api.rhobear.ai/v1/auth/device/start")
  } finally { await rm(home, { recursive: true, force: true }) }
})

/** A cloud that answers the browser sign-in (rhobear-builds#330): start, then finish with the code the browser brought. */
function browserCloud(started: Record<string, unknown> = {}) {
  const calls: Array<{ path: string; body: Record<string, unknown> }> = []
  const send = async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input))
    const body = init?.body ? JSON.parse(String(init.body)) : {}
    calls.push({ path: url.pathname, body })
    if (url.pathname === "/v1/auth/rhobear/start") {
      return Response.json({ handoff: `rho_app_hand_rho.${body.port}.synthetic`, secret: "rho_app_secret_synthetic", method: body.method,
        ...(body.method === "email" ? { sent: true } : { url: `https://auth.example.test/auth/${body.method}/start` }), ...started })
    }
    if (url.pathname === "/v1/auth/rhobear/cancel") return Response.json({ ok: true })
    if (url.pathname === "/v1/auth/rhobear/finish") {
      if (body.secret !== "rho_app_secret_synthetic" || body.code !== "rho_app_code_synthetic") return Response.json({ error: "sign_in_not_finished" }, { status: 400 })
      return Response.json({ accessToken: "synthetic-session-secret", email: "person@example.test", signedInWith: "github" })
    }
    if (url.pathname === "/v1/inference/keys") return Response.json({ id: "key-1", token: "synthetic-inference-key", baseUrl: "https://proxy.example.test/v1" })
    throw new Error("unexpected request")
  }
  return { calls, send }
}

const landOn = (port: unknown, query: string) => fetch(`http://127.0.0.1:${port}/rho/callback?${query}`)

test("GitHub, Google and Apple sign in through the browser and come back to this computer", async () => {
  for (const kind of ["github", "google", "apple"] as const) {
    const home = await mkdtemp(join(tmpdir(), "rho-oauth-test-"))
    try {
      const { calls, send } = browserCloud()
      const oauth = makeRhoBrowserOAuth({ home, vault: vault(), send, label: "Studio" }, kind)
      expect(oauth.method.id).toBe(kind)
      const credential = await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
        const attempt = yield* oauth.authorize({ cloud: "https://example.test" })
        if (attempt.mode !== "auto") throw new Error("expected auto")
        expect(attempt.url).toBe(`https://auth.example.test/auth/${kind}/start`)
        const fiber = yield* attempt.callback.pipe(Effect.forkChild({ startImmediately: true }))
        const start = calls[0]!.body
        expect(start).toMatchObject({ method: kind, returnTo: "rho", label: "Studio" })
        expect(start.email).toBeUndefined()
        // Another sign-in's landing is turned away and leaves this one waiting.
        expect((yield* Effect.promise(() => landOn(start.port, "handoff=rho_app_hand_rho.1.other&code=x"))).status).toBe(400)
        const page = yield* Effect.promise(() => landOn(start.port, `handoff=${encodeURIComponent(`rho_app_hand_rho.${start.port}.synthetic`)}&code=rho_app_code_synthetic`))
        expect(page.status).toBe(200)
        return yield* Fiber.join(fiber)
      })))
      expect(calls.find((call) => call.path === "/v1/auth/rhobear/finish")!.body).toEqual({ handoff: `rho_app_hand_rho.${calls[0]!.body.port}.synthetic`, code: "rho_app_code_synthetic", secret: "rho_app_secret_synthetic" })
      expect(JSON.stringify(credential)).not.toContain("synthetic-session-secret")
      expect(JSON.stringify(credential)).not.toContain("synthetic-inference-key")
      expect(JSON.stringify(credential)).not.toContain("rho_app_secret_synthetic")
    } finally { await rm(home, { recursive: true, force: true }) }
  }
})

test("an emailed sign-in link comes back to this computer too", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-oauth-test-"))
  try {
    const { calls, send } = browserCloud()
    const oauth = makeRhoBrowserOAuth({ home, vault: vault(), send, label: "Studio" }, "email")
    expect(oauth.method.form?.find((field) => field.key === "email")).toMatchObject({ required: true })
    await expect(Effect.runPromise(Effect.scoped(oauth.authorize({})))).rejects.toThrow("Account email is required")
    await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
      const attempt = yield* oauth.authorize({ email: " person@example.test " })
      if (attempt.mode !== "auto") throw new Error("expected auto")
      expect(attempt.instructions).toContain("person@example.test")
      expect(calls[0]!.body).toMatchObject({ method: "email", email: "person@example.test", returnTo: "rho" })
      expect(calls[0]!.path).toBe("/v1/auth/rhobear/start")
      const fiber = yield* attempt.callback.pipe(Effect.forkChild({ startImmediately: true }))
      const port = calls[0]!.body.port
      yield* Effect.promise(() => landOn(port, `handoff=${encodeURIComponent(`rho_app_hand_rho.${port}.synthetic`)}&code=rho_app_code_synthetic`))
      yield* Fiber.join(fiber)
    })))
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("a sign-in that stops waiting tells the cloud, and one that came back does not", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-oauth-test-"))
  try {
    const { calls, send } = browserCloud()
    const oauth = makeRhoBrowserOAuth({ home, vault: vault(), send, label: "Studio" }, "email")
    const before = Date.now()
    const attempt = await Effect.runPromise(Effect.scoped(oauth.authorize({ email: "person@example.test" })))
    // It listens a little longer than it told the cloud, so the cloud is the one that says "too late".
    expect(calls[0]!.body.waits).toBe(3600)
    expect(attempt.expiresAt).toBeGreaterThan(before + 3600_000)
    await new Promise((resolve) => setTimeout(resolve, 10))
    const port = calls[0]!.body.port
    expect(calls.slice(1)).toEqual([
      { path: "/v1/auth/rhobear/cancel", body: { handoff: `rho_app_hand_rho.${port}.synthetic`, secret: "rho_app_secret_synthetic" } },
    ])
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("a browser sign-in the cloud turned down says why and keeps nothing", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-oauth-test-"))
  try {
    const { calls, send } = browserCloud()
    const store = vault()
    const oauth = makeRhoBrowserOAuth({ home, vault: store, send, label: "Studio" }, "google")
    const outcome = await Effect.runPromise(Effect.scoped(Effect.gen(function* () {
      const attempt = yield* oauth.authorize({})
      if (attempt.mode !== "auto") throw new Error("expected auto")
      const fiber = yield* attempt.callback.pipe(Effect.forkChild({ startImmediately: true }))
      const port = calls[0]!.body.port
      const page = yield* Effect.promise(() => landOn(port, `handoff=${encodeURIComponent(`rho_app_hand_rho.${port}.synthetic`)}&error=expired`))
      expect(page.status).toBe(400)
      return yield* Effect.flip(Fiber.join(fiber))
    })))
    expect(outcome instanceof Error ? outcome.message : "").toContain("expired")
    expect(calls.map((call) => call.path)).toEqual(["/v1/auth/rhobear/start"])
  } finally { await rm(home, { recursive: true, force: true }) }
})


test("a second account cannot silently adopt the existing account session", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-oauth-test-"))
  try {
    const store = vault()
    const tokens = ["session-a", "session-b"]
    const revoked: string[] = []
    let now = Date.parse("2030-01-01T00:00:00Z")
    const send = async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith("/v1/auth/device/start")) return Response.json({ code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:01:00Z" })
      if (url.endsWith("/v1/auth/device/poll")) return Response.json({ status: "approved", token: tokens.shift() })
      if (url.endsWith("/v1/inference/keys")) return Response.json({ id: "key-a", token: "inference-a", baseUrl: "https://proxy.example.test/v1" })
      if (url.endsWith("/v1/auth/devices")) {
        const authorization = new Headers(init?.headers).get("authorization") ?? ""
        return Response.json({ devices: [{ id: authorization.endsWith("session-b") ? "device-b" : "device-a", current: true }] })
      }
      if (url.endsWith("/v1/auth/devices/device-b") && init?.method === "DELETE") { revoked.push("session-b"); return Response.json({ ok: true }) }
      throw new Error(`unexpected request: ${init?.method} ${url}`)
    }
    const oauth = makeRhoOAuth({ home, vault: store, send, now: () => now, sleep: async (ms) => { now += ms }, label: "Studio" })
    const signIn = async (email: string) => {
      const attempt = await Effect.runPromise(Effect.scoped(oauth.authorize({ cloud: "https://example.test", email })))
      if (attempt.mode !== "auto") throw new Error("expected auto")
      return Effect.runPromise(attempt.callback)
    }
    await signIn("person-a@example.test")
    const { readCloudSession } = await import("../src/rho/session")
    const original = readCloudSession(home)

    await expect(signIn("person-b@example.test")).rejects.toThrow(/different RHOBEAR account/i)

    expect(revoked).toEqual(["session-b"])
    expect(readCloudSession(home)).toEqual(original)
    expect(await store.probe(`rho-session-${original!.sessionId}`)).toBe("session-a")
    expect(await store.probe(`rho-inference-${original!.sessionId}`)).toBe("inference-a")
  } finally { await rm(home, { recursive: true, force: true }) }
})


/** Holds the real account lifecycle lock the way a slow disconnect in another process does. */
async function holdLifecycleLock(home: string) {
  const { Flock } = await import("@openrho/util/flock")
  return Flock.acquire("rho-account-lifecycle", { dir: join(home, ".locks"), timeoutMs: 20_000 })
}

test("an approved session is revoked when the account lifecycle lock cannot be acquired", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-oauth-lock-fail-"))
  try {
    const store = vault()
    const lock = await holdLifecycleLock(home)
    const ended: string[] = []
    const oauth = makeRhoOAuth({ home, vault: store, label: "Studio", lockTimeoutMs: 250, send: async (input, init) => {
      const url = String(input)
      if (url.endsWith("/v1/auth/device/start")) return Response.json({ code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:01:00Z" })
      if (url.endsWith("/v1/auth/device/poll")) return Response.json({ status: "approved", token: "approved-session-secret" })
      if (url.endsWith("/v1/inference/keys")) return Response.json({ id: "approved-key", token: "inference-secret", baseUrl: "https://proxy.example.test/v1" })
      if (url.endsWith("/v1/auth/devices")) { ended.push(new Headers(init?.headers).get("authorization") ?? ""); return Response.json({ devices: [{ id: "device-failed", current: true }] }) }
      if (url.endsWith("/v1/auth/devices/device-failed")) return Response.json({ ok: true })
      throw new Error(`unexpected ${url}`)
    } })
    const attempt = await Effect.runPromise(Effect.scoped(oauth.authorize({ cloud: "https://example.test", email: "person@example.test" })))
    if (attempt.mode !== "auto") throw new Error("expected auto")
    await expect(Effect.runPromise(attempt.callback)).rejects.toThrow("the issued session was revoked")
    expect(ended).toEqual(["Bearer approved-session-secret"])
    expect(readCloudSession(home)).toBeNull()
    const { pendingCloudCleanup } = await import("../src/rho/session")
    expect(pendingCloudCleanup(home)).toBe(0)
    await lock.release()
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("an approved session lock failure journals its session when the cloud cannot revoke it", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-oauth-lock-journal-"))
  try {
    const store = vault()
    const lock = await holdLifecycleLock(home)
    const oauth = makeRhoOAuth({ home, vault: store, label: "Studio", lockTimeoutMs: 250, send: async (input) => {
      const url = String(input)
      if (url.endsWith("/v1/auth/device/start")) return Response.json({ code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:01:00Z" })
      if (url.endsWith("/v1/auth/device/poll")) return Response.json({ status: "approved", token: "approved-session-secret" })
      if (url.endsWith("/v1/inference/keys")) return Response.json({ id: "approved-key", token: "inference-secret", baseUrl: "https://proxy.example.test/v1" })
      if (url.endsWith("/v1/auth/devices")) return new Response(null, { status: 503 })
      throw new Error(`unexpected ${url}`)
    } })
    const attempt = await Effect.runPromise(Effect.scoped(oauth.authorize({ cloud: "https://example.test", email: "person@example.test" })))
    if (attempt.mode !== "auto") throw new Error("expected auto")
    await expect(Effect.runPromise(attempt.callback)).rejects.toThrow("journaled for cleanup")
    const { pendingCloudCleanup } = await import("../src/rho/session")
    expect(pendingCloudCleanup(home)).toBe(1)
    const account = JSON.parse(await readFile(join(home, "cloud-pending.json"), "utf8"))[0].account as string
    expect(await store.probe(account)).toBe("approved-session-secret")
    await lock.release()
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("cancelling while waiting for the account lifecycle lock still ends the approved session", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-oauth-lock-cancel-"))
  try {
    const store = vault()
    const lock = await holdLifecycleLock(home)
    let markApproved!: () => void
    const approvedSeen = new Promise<void>((resolve) => { markApproved = resolve })
    const revoked = { current: false }
    const oauth = makeRhoOAuth({ home, vault: store, label: "Studio", send: async (input) => {
      const url = String(input)
      if (url.endsWith("/v1/auth/device/start")) return Response.json({ code: "ABCD-2345", poll: "synthetic_poll_handle_12345", expiresAt: "2030-01-01T00:01:00Z" })
      if (url.endsWith("/v1/auth/device/poll")) { markApproved(); return Response.json({ status: "approved", token: "approved-session-secret" }) }
      if (url.endsWith("/v1/inference/keys")) return Response.json({ id: "approved-key", token: "inference-secret", baseUrl: "https://proxy.example.test/v1" })
      if (url.endsWith("/v1/auth/devices")) { revoked.current = true; return Response.json({ devices: [{ id: "device-failed", current: true }] }) }
      if (url.endsWith("/v1/auth/devices/device-failed")) return Response.json({ ok: true })
      throw new Error(`unexpected ${url}`)
    } })
    const attempt = await Effect.runPromise(Effect.scoped(oauth.authorize({ cloud: "https://example.test", email: "person@example.test" })))
    if (attempt.mode !== "auto") throw new Error("expected auto")
    const fiber = Effect.runFork(attempt.callback)
    await approvedSeen
    // The retry is now inside the lifecycle lock's wait loop, holding an already-issued session.
    await new Promise((resolve) => setTimeout(resolve, 500))
    await Effect.runPromise(Fiber.interrupt(fiber))
    const ended = await new Promise((resolve) => {
      const stop = setTimeout(() => resolve(false), 5_000)
      const check = () => { if (revoked.current) { clearTimeout(stop); resolve(true); return } setTimeout(check, 20) }
      check()
    })
    expect(ended).toBe(true)
    const { pendingCloudCleanup } = await import("../src/rho/session")
    expect(pendingCloudCleanup(home)).toBe(0)
    expect(readCloudSession(home)).toBeNull()
    await lock.release()
  } finally { await rm(home, { recursive: true, force: true }) }
})

test("cross-process disconnect excludes an OAuth retry and permits a fresh sign-in", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-oauth-lifecycle-test-"))
  const release = join(home, "release-disconnect")
  let removal: Promise<void> | undefined
  let retry: ReturnType<typeof runLockWorker> | undefined
  try {
    const store = rhoFileVault(join(home, "vault"))
    await commitCloudCredential({ url: "https://example.test", email: "person@example.test", token: "original-session-secret", signedInAt: "2030-01-01T00:00:00Z" }, store, home)
    const session = await readCloudCredential(store, home)
    if (!session) throw new Error("fixture session missing")
    await provisionInferenceKey(session, store, home, async () => Response.json({ id: "old-key", token: "old-inference-secret", baseUrl: "https://proxy.example.test/v1" }))
    const paused = join(home, "disconnect-paused")
    const send: Fetch = async (input, init) => {
      const url = String(input)
      if (url.endsWith("/v1/inference/keys/old-key")) return Response.json({ ok: true })
      if (url.endsWith("/v1/auth/devices")) {
        await writeFile(paused, "old inference key deleted")
        await waitForFile(release, 5_000)
        return Response.json({ devices: [{ id: "old-device", current: true }] })
      }
      if (url.endsWith("/v1/auth/devices/old-device")) return Response.json({ ok: true })
      throw new Error(`Unexpected request: ${init?.method} ${url}`)
    }
    const oauth = makeRhoOAuth({ home, vault: store, send, label: "Studio" })
    if (!oauth.revoke) throw new Error("RHO revoke missing")
    const marker = Credential.OAuth.make({ type: "oauth", methodID: Integration.MethodID.make("device"), access: VAULT_MARKER, refresh: VAULT_MARKER, expires: 0, metadata: { sessionId: session.sessionId } })
    removal = Effect.runPromise(oauth.revoke(marker))
    await waitForFile(paused)

    retry = runLockWorker(join(import.meta.dir, "fixture/rho-oauth-worker.ts"), { home, token: "fresh-session-secret", keyID: "fresh-key" })
    await Promise.race([
      waitForFile(join(home, "oauth-worker-approved"), 10_000),
      retry.then((outcome) => { throw new Error(outcome.stderr.toString() || `OAuth worker exited ${outcome.code}`) }),
    ])
    const mintedDuringDisconnect = await waitForFile(join(home, "oauth-worker-minted"), 250).then(() => true, () => false)
    await writeFile(release, "continue")
    await removal
    const outcome = await retry
    if (outcome.code !== 0) throw new Error(outcome.stderr.toString())
    const retried = JSON.parse(await readFile(join(home, "oauth-worker-result.json"), "utf8")) as Credential.OAuth
    const retrySession = retried.metadata?.sessionId
    if (typeof retrySession !== "string") throw new Error("OAuth worker returned no session identifier")
    const current = readCloudSession(home)
    const inference = JSON.parse(await readFile(join(home, "inference.json"), "utf8")) as { sessionId: string }

    expect(mintedDuringDisconnect).toBe(false)
    expect(retrySession).not.toBe(session.sessionId)
    expect(current?.sessionId).toBe(retrySession)
    expect(inference.sessionId).toBe(retrySession)
    expect(await store.get(`rho-inference-${session.sessionId}`)).toBeNull()
    expect(await store.get(`rho-inference-${retrySession}`)).toBe("fresh-key-secret")
  } finally {
    await writeFile(release, "continue").catch(() => undefined)
    await removal?.catch(() => undefined)
    await retry
    await rm(home, { recursive: true, force: true })
  }
})
