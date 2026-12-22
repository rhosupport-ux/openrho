import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { Context, Effect, Exit } from "effect"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"
import { call, Panels } from "../src/handlers/rhobear"

// Signed out, with no cloud: the routes never reach the machine's real RHOBEAR sign-in.
const signedOut = {
  account: async () => null,
  keys: async () => null,
  createKey: async () => null,
  revokeKey: async () => null,
  credit: async () => null,
  mcp: async () => null,
  servers: async () => null,
  remote: async () => null,
  setRemote: async () => null,
  removeComputer: async () => null,
} as unknown as Context.Service.Shape<typeof Panels>

const password = "synthetic-password"

/** Sends one request to a fresh server whose account panels are signed out; `auth` starts it with a password. */
const send = (method: string, route: string, body?: unknown, auth = false, panels = signedOut) =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("opencode-rhobear-endpoint-")))
    const global = path.join(tmp.path, "global")
    yield* Effect.promise(() => fs.mkdir(global))
    const handler = yield* ServerFetch.make({
      ...(auth ? { password } : {}),
      database: { path: ":memory:" },
      config: { directory: global },
      fs: { filewatcher: false },
      models: { fetch: false },
    }).pipe(Effect.provideService(Panels, panels))
    const headers = new Headers()
    if (body !== undefined) headers.set("content-type", "application/json")
    if (auth) headers.set("authorization", `Basic ${btoa(`opencode:${password}`)}`)
    const response = yield* Effect.promise(() =>
      handler(
        new Request(new URL(route, "http://opencode.local"), {
          method,
          headers,
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      ),
    )
    // A path no route matches answers with an empty body.
    const text = yield* Effect.promise(() => response.text())

    return { status: response.status, body: text ? JSON.parse(text) : undefined }
  })

const reads = [
  "/api/experimental/rhobear/account",
  "/api/experimental/rhobear/keys",
  "/api/experimental/rhobear/credit",
  "/api/experimental/rhobear/mcp",
  "/api/experimental/rhobear/servers",
  "/api/experimental/rhobear/remote",
]

it.live("every RHOBEAR account read answers null while signed out", () =>
  Effect.gen(function* () {
    for (const route of reads) {
      const result = yield* send("GET", route, undefined, true)
      expect({ route, status: result.status, body: result.body }).toEqual({ route, status: 200, body: null })
    }
  }),
)

it.live("a cloud failure is the service-unavailable error with its message; an answer passes through", () =>
  Effect.gen(function* () {
    const failed = yield* Effect.exit(call(() => Promise.reject(new Error("The cloud request failed (HTTP 502)"))))
    expect(Exit.isFailure(failed) && JSON.stringify(failed.cause)).toContain("The cloud request failed (HTTP 502)")
    expect(Exit.isFailure(failed) && JSON.stringify(failed.cause)).toContain('"service":"rhobear"')
    expect(yield* call(() => Promise.resolve({ balanceUsd: 3 }))).toEqual({ balanceUsd: 3 })
  }),
)

// The account service may not have the About you route yet; the read answers null instead of failing to encode.
it.live("the profile read answers null while the account service has no About you route", () =>
  Effect.gen(function* () {
    const panels = { ...signedOut, profile: async () => null } as unknown as Context.Service.Shape<typeof Panels>
    const result = yield* send("GET", "/api/experimental/rhobear/profile", undefined, true, panels)
    expect(result).toEqual({ status: 200, body: null })
  }),
)

// The desktop starts its service with a password (its sidecar credentials); the server's Basic auth then guards these
// routes like every other, so no other local process or page can mint or revoke a key.
it.live("with the service's password set, the account routes refuse a request without it", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("opencode-rhobear-auth-")))
    const global = path.join(tmp.path, "global")
    yield* Effect.promise(() => fs.mkdir(global))
    const handler = yield* ServerFetch.make({
      password: "synthetic-password",
      database: { path: ":memory:" },
      config: { directory: global },
      fs: { filewatcher: false },
      models: { fetch: false },
    }).pipe(Effect.provideService(Panels, signedOut))
    const post = (headers: Record<string, string>) =>
      Effect.promise(() =>
        handler(
          new Request("http://opencode.local/api/experimental/rhobear/keys", {
            method: "POST",
            body: JSON.stringify({ label: "Studio PC" }),
            headers: { "content-type": "application/json", ...headers },
          }),
        ),
      )
    expect((yield* post({})).status).toBe(401)
    // With it, the route runs: signed out here, so its answer is null.
    const authorized = yield* post({ authorization: `Basic ${btoa("opencode:synthetic-password")}` })
    expect(authorized.status).toBe(200)
    expect(yield* Effect.promise(() => authorized.json())).toBeNull()
  }),
)

// A server started without a password (a plain `serve`) lets any local caller in, so it shows none of the account.
it.live("a server without a password refuses every account route", () =>
  Effect.gen(function* () {
    for (const route of reads)
      expect({ route, status: (yield* send("GET", route)).status }).toEqual({ route, status: 403 })
    const created = yield* send("POST", "/api/experimental/rhobear/keys", { label: "Studio PC" })
    expect(created.status).toBe(403)
    expect(created.body.message).toContain("password")
    expect((yield* send("DELETE", "/api/experimental/rhobear/keys/k-1")).status).toBe(403)
  }),
)

it.live("making and revoking a key hand the panels its name and id, and answer with theirs", () =>
  Effect.gen(function* () {
    const calls: string[] = []
    const account = "a".repeat(32)
    // SAFETY: the routes call only createKey and revokeKey here; the rest stay the signed-out stubs.
    const recording = {
      ...signedOut,
      createKey: async (label: string) => {
        calls.push(`create ${label}`)
        return { id: "k-9", token: "synthetic-token", baseUrl: "https://proxy.example.test/v1", account }
      },
      revokeKey: async (id: string, bound?: string) => {
        calls.push(`revoke ${id} ${bound ?? "unbound"}`)
        return bound === undefined || bound === account ? { revoked: true } : { revoked: false, otherAccount: true }
      },
    } as unknown as Context.Service.Shape<typeof Panels>
    const created = yield* send("POST", "/api/experimental/rhobear/keys", { label: "Studio PC" }, true, recording)
    expect(created).toEqual({
      status: 200,
      body: { id: "k-9", token: "synthetic-token", baseUrl: "https://proxy.example.test/v1", account },
    })
    const revoked = yield* send("DELETE", "/api/experimental/rhobear/keys/k-1", undefined, true, recording)
    expect(revoked).toEqual({ status: 200, body: { revoked: true } })
    // A cleanup bound to the account that made the key carries it to core, which refuses it under another account.
    const other = "0".repeat(32)
    const bound = yield* send(
      "DELETE",
      `/api/experimental/rhobear/keys/k-9?account=${other}`,
      undefined,
      true,
      recording,
    )
    expect(bound).toEqual({ status: 200, body: { revoked: false, otherAccount: true } })
    // Only an opaque account id is taken: anything else never reaches core.
    const odd = yield* send(
      "DELETE",
      "/api/experimental/rhobear/keys/k-9?account=a%40example.test",
      undefined,
      true,
      recording,
    )
    expect(odd.status).toBe(400)
    expect(calls).toEqual(["create Studio PC", "revoke k-1 unbound", `revoke k-9 ${other}`])
  }),
)

it.live("a key id that isn't a plain id never reaches the panels, so it can't steer the cloud request", () =>
  Effect.gen(function* () {
    const calls: string[] = []
    // SAFETY: the route calls only revokeKey here; the rest stay the signed-out stubs.
    const recording = {
      ...signedOut,
      revokeKey: async (id: string) => {
        calls.push(id)
        return { revoked: true }
      },
    } as unknown as Context.Service.Shape<typeof Panels>
    // Refused by the route's id check (400), or matching no route at all once the path is decoded (404).
    for (const id of ["..%2Fv1%2Fmcp", "k%2F1", "k%3F1", "k%201", "k..1"])
      expect([400, 404]).toContain(
        (yield* send("DELETE", `/api/experimental/rhobear/keys/${id}`, undefined, true, recording)).status,
      )
    expect(calls).toEqual([])
    const plain = yield* send("DELETE", "/api/experimental/rhobear/keys/key_01J9.x-7:a", undefined, true, recording)
    expect(plain.status).toBe(200)
    expect(calls).toEqual(["key_01J9.x-7:a"])
  }),
)

it.live("a key's name is 1 to 80 characters, as the cloud allows, and never only spaces", () =>
  Effect.gen(function* () {
    expect((yield* send("POST", "/api/experimental/rhobear/keys", { label: "   " }, true)).status).toBe(400)
    expect((yield* send("POST", "/api/experimental/rhobear/keys", { label: "" }, true)).status).toBe(400)
    expect((yield* send("POST", "/api/experimental/rhobear/keys", { label: "x".repeat(81) }, true)).status).toBe(400)
  }),
)
