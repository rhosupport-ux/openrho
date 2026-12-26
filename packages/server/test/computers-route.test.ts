import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { commitCloudCredential, readCloudSession } from "@openrho/core/rho/session"
import { makeRhoPanels } from "@openrho/core/rho/panels"
import type { CredentialVault } from "@openrho/core/rho/credential-vault"
import { cloudBase } from "@openrho/core/rho/device"
import { Effect } from "effect"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { ContentHeaders } from "../src/content-headers"
import { ServerFetch } from "../src/fetch"
import { Panels } from "../src/handlers/rhobear"

const password = "synthetic-password"
const basic = `Basic ${btoa(`opencode:${password}`)}`
const SELF = "11111111-1111-4111-8111-111111111111"
const OTHER = "22222222-2222-4222-8222-222222222222"

function vault(): CredentialVault {
  const values = new Map<string, string>()
  return {
    available: async () => null,
    get: async (id) => values.get(id) ?? null,
    probe: async (id) => values.get(id) ?? null,
    set: async (id, value) => {
      values.set(id, value)
    },
    delete: async (id) => {
      values.delete(id)
    },
  }
}

type Seen = { method: string; path: string; headers: Headers; body?: string; signal: AbortSignal }

/** A stand-in cloud on loopback: it records what reached it and answers with the test's own handler. */
function standIn(answer: (request: Request) => Response | Promise<Response>) {
  const seen: Seen[] = []
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url)
      const body = request.method === "GET" || request.method === "HEAD" ? undefined : await request.clone().text()
      seen.push({
        method: request.method,
        path: `${url.pathname}${url.search}`,
        headers: request.headers,
        body,
        signal: request.signal,
      })
      return answer(request)
    },
  })
  return { url: `http://127.0.0.1:${server.port}`, seen, stop: () => server.stop(true) }
}

const boot = (options: { url?: string; signedIn?: boolean; password?: boolean } = {}) =>
  Effect.gen(function* () {
    const tmp = yield* tmpdirScoped("openrho-computers-route-")
    const global = path.join(tmp.path, "global")
    yield* Effect.promise(() => fs.mkdir(global))
    const store = vault()
    if (options.signedIn !== false) {
      yield* Effect.promise(() =>
        commitCloudCredential(
          {
            url: options.url!,
            email: "a@example.test",
            token: "synthetic-session",
            signedInAt: "2026-12-24T00:00:00.000Z",
          },
          store,
          tmp.path,
        ),
      )
      const session = readCloudSession(tmp.path)!
      yield* Effect.promise(() =>
        fs.writeFile(
          path.join(tmp.path, "machine.json"),
          JSON.stringify({ sessionId: session.sessionId, url: cloudBase(options.url!), id: SELF, name: "This one" }),
        ),
      )
    }
    const panels = makeRhoPanels({ home: tmp.path, vault: store })
    const handler = yield* ServerFetch.make({
      ...(options.password === false ? {} : { password }),
      database: { path: ":memory:" },
      config: { directory: global },
      fs: { filewatcher: false },
      models: { fetch: false },
    }).pipe(Effect.provideService(Panels, panels))
    return { handler, home: tmp.path }
  })

const send = (
  handler: (request: Request) => Promise<Response>,
  method: string,
  route: string,
  init: { body?: unknown; auth?: boolean; headers?: Record<string, string>; signal?: AbortSignal } = {},
) =>
  Effect.promise(() => {
    const headers = new Headers(init.headers)
    if (init.auth !== false) headers.set("authorization", basic)
    if (init.body !== undefined) headers.set("content-type", "application/json")
    return handler(
      new Request(new URL(route, "http://openrho.local"), {
        method,
        headers,
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        ...(init.signal ? { signal: init.signal } : {}),
      }),
    )
  })

const read = (response: Response) =>
  Effect.promise(async () => ({ status: response.status, headers: response.headers, text: await response.text() }))

it.live("the list names the account's other computers and leaves this one out", () =>
  Effect.gen(function* () {
    const cloud = yield* Effect.acquireRelease(
      Effect.sync(() =>
        standIn((request) => {
          if (new URL(request.url).pathname === "/v1/machines")
            return Response.json({
              machines: [
                { id: SELF, name: "This one", online: true },
                { id: OTHER, name: "Studio PC", os: "linux", version: "2.6.0", online: false, away: "switched_off" },
              ],
            })
          return new Response("", { status: 404 })
        }),
      ),
      (value) => Effect.sync(() => value.stop()),
    )
    const server = yield* boot({ url: cloud.url })
    const response = yield* read(yield* send(server.handler, "GET", "/api/experimental/rhobear/computers"))
    expect(response.status).toBe(200)
    expect(JSON.parse(response.text)).toEqual({
      computers: [{ id: OTHER, name: "Studio PC", os: "linux", version: "2.6.0", online: false, away: "switched_off" }],
    })
    expect(cloud.seen[0]?.headers.get("authorization")).toBe("Bearer synthetic-session")
    expect(response.text).not.toContain("synthetic-session")
  }),
)

it.live("signed out answers null for the list and 401 signed_out for the door, with no cloud call", () =>
  Effect.gen(function* () {
    const cloud = yield* Effect.acquireRelease(
      Effect.sync(() => standIn(() => new Response("", { status: 500 }))),
      (value) => Effect.sync(() => value.stop()),
    )
    const server = yield* boot({ url: cloud.url, signedIn: false })
    const list = yield* read(yield* send(server.handler, "GET", "/api/experimental/rhobear/computers"))
    expect(list.status).toBe(200)
    expect(list.text).toBe("null")
    const door = yield* read(
      yield* send(server.handler, "GET", `/api/experimental/rhobear/computers/${OTHER}/c/api/session`),
    )
    expect(door.status).toBe(401)
    expect(JSON.parse(door.text)).toEqual({ error: "signed_out" })
    expect(cloud.seen).toHaveLength(0)
  }),
)

it.live("a cloud that does not answer is 503 for the list and 502 for the door", () =>
  Effect.gen(function* () {
    const cloud = yield* Effect.acquireRelease(
      Effect.sync(() => standIn(() => new Response("", { status: 500 }))),
      (value) => Effect.sync(() => value.stop()),
    )
    const server = yield* boot({ url: cloud.url })
    cloud.stop()
    const list = yield* read(yield* send(server.handler, "GET", "/api/experimental/rhobear/computers"))
    expect(list.status).toBe(503)
    const door = yield* read(
      yield* send(server.handler, "GET", `/api/experimental/rhobear/computers/${OTHER}/c/api/session`),
    )
    expect(door.status).toBe(502)
    expect(JSON.parse(door.text)).toEqual({ error: "machine_unreachable" })
  }),
)

it.live("a GET passes through, with the session on the cloud call and never in the answer", () =>
  Effect.gen(function* () {
    const cloud = yield* Effect.acquireRelease(
      Effect.sync(() =>
        standIn((request) => {
          if (new URL(request.url).pathname === `/v1/machines/${OTHER}/c/api/session`)
            return new Response('{"ok":true}', {
              headers: { "content-type": "application/json", "set-cookie": "session=secret", "x-secret": "no" },
            })
          return new Response("", { status: 404 })
        }),
      ),
      (value) => Effect.sync(() => value.stop()),
    )
    const server = yield* boot({ url: cloud.url })
    const response = yield* read(
      yield* send(server.handler, "GET", `/api/experimental/rhobear/computers/${OTHER}/c/api/session?x=1`, {
        headers: { "x-request-id": "r-1", cookie: "window=1" },
      }),
    )
    expect(response.status).toBe(200)
    expect(response.text).toBe('{"ok":true}')
    expect(response.headers.get("content-type")).toBe("application/json")
    expect(response.headers.has("set-cookie")).toBe(false)
    expect(response.headers.has("x-secret")).toBe(false)
    expect(response.text).not.toContain("synthetic-session")
    expect(cloud.seen[0]?.path).toBe(`/v1/machines/${OTHER}/c/api/session?x=1`)
    expect(cloud.seen[0]?.headers.get("authorization")).toBe("Bearer synthetic-session")
    expect(cloud.seen[0]?.headers.get("cookie")).toBeNull()
    expect(cloud.seen[0]?.headers.get("x-request-id")).toBe("r-1")
  }),
)

it.live("a POST body reaches the other computer", () =>
  Effect.gen(function* () {
    const cloud = yield* Effect.acquireRelease(
      Effect.sync(() =>
        standIn((request) =>
          new URL(request.url).pathname === `/v1/machines/${OTHER}/c/api/session`
            ? Response.json({ made: true }, { status: 201 })
            : new Response("", { status: 404 }),
        ),
      ),
      (value) => Effect.sync(() => value.stop()),
    )
    const server = yield* boot({ url: cloud.url })
    const response = yield* read(
      yield* send(server.handler, "POST", `/api/experimental/rhobear/computers/${OTHER}/c/api/session`, {
        body: { text: "hi" },
      }),
    )
    expect(response.status).toBe(201)
    expect(JSON.parse(response.text)).toEqual({ made: true })
    expect(cloud.seen[0]?.method).toBe("POST")
    expect(cloud.seen[0]?.body).toBe('{"text":"hi"}')
  }),
)

it.live("a path off the list, an encoded slash, a walk up or a bad id is 403 with no cloud call", () =>
  Effect.gen(function* () {
    const cloud = yield* Effect.acquireRelease(
      Effect.sync(() => standIn(() => Response.json({ should: "not be asked" }))),
      (value) => Effect.sync(() => value.stop()),
    )
    const server = yield* boot({ url: cloud.url })
    const cases: [string, string][] = [
      ["GET", `/api/experimental/rhobear/computers/${OTHER}/c/api/secret`],
      ["GET", `/api/experimental/rhobear/computers/${OTHER}/c/api/session%2F..%2Fx`],
      ["GET", `/api/experimental/rhobear/computers/${OTHER}/c/..%2Fapi%2Fsession`],
      ["GET", `/api/experimental/rhobear/computers/${OTHER}/c/api/session/a%2Fb`],
      ["GET", `/api/experimental/rhobear/computers/not-a-uuid/c/api/session`],
      ["PATCH", `/api/experimental/rhobear/computers/${OTHER}/c/api/session`],
    ]
    for (const [method, route] of cases) {
      const response = yield* read(yield* send(server.handler, method, route))
      expect({ method, route, status: response.status }).toEqual({ method, route, status: 403 })
      expect(JSON.parse(response.text)).toEqual({ error: "machine_scope" })
    }
    // A literal walk up is tidied by the URL parser before any route sees it; it must not reach the cloud either.
    const walked = yield* read(
      yield* send(server.handler, "GET", `/api/experimental/rhobear/computers/${OTHER}/c/../api/session`),
    )
    expect([403, 404]).toContain(walked.status)
    expect(cloud.seen).toHaveLength(0)
  }),
)

it.live("the other computer's 401, 404 and 503 are handed on as they come", () =>
  Effect.gen(function* () {
    const cloud = yield* Effect.acquireRelease(
      Effect.sync(() =>
        standIn((request) => {
          const path = new URL(request.url).pathname
          if (path.endsWith("/c/api/session/missing"))
            return Response.json({ error: "machine_not_found" }, { status: 404 })
          if (path.endsWith("/c/api/event")) return Response.json({ error: "machine_offline" }, { status: 503 })
          if (path.endsWith("/c/api/session")) return Response.json({ error: "session_expired" }, { status: 401 })
          return new Response("", { status: 500 })
        }),
      ),
      (value) => Effect.sync(() => value.stop()),
    )
    const server = yield* boot({ url: cloud.url })
    const missing = yield* read(
      yield* send(server.handler, "GET", `/api/experimental/rhobear/computers/${OTHER}/c/api/session/missing`),
    )
    expect(missing.status).toBe(404)
    expect(JSON.parse(missing.text)).toEqual({ error: "machine_not_found" })
    const offline = yield* read(
      yield* send(server.handler, "GET", `/api/experimental/rhobear/computers/${OTHER}/c/api/event`),
    )
    expect(offline.status).toBe(503)
    expect(JSON.parse(offline.text)).toEqual({ error: "machine_offline" })
    const expired = yield* read(
      yield* send(server.handler, "GET", `/api/experimental/rhobear/computers/${OTHER}/c/api/session`),
    )
    expect(expired.status).toBe(401)
    expect(JSON.parse(expired.text)).toEqual({ error: "session_expired" })
  }),
)

it.live("the makers come from the other computer's models, with RHOBEAR for its own provider", () =>
  Effect.gen(function* () {
    const cloud = yield* Effect.acquireRelease(
      Effect.sync(() =>
        standIn((request) => {
          if (new URL(request.url).pathname === `/v1/machines/${OTHER}/c/api/model`)
            return Response.json({
              location: { directory: "/home/studio" },
              data: [
                { id: "m1", providerID: "rhobear" },
                { id: "m2", providerID: "anthropic" },
                { id: "m3", providerID: "unknown-provider" },
              ],
            })
          return new Response("", { status: 404 })
        }),
      ),
      (value) => Effect.sync(() => value.stop()),
    )
    const server = yield* boot({ url: cloud.url })
    const response = yield* read(
      yield* send(
        server.handler,
        "GET",
        `/api/experimental/rhobear/computers/${OTHER}/c/api/provider?location[directory]=/home/studio`,
      ),
    )
    expect(response.status).toBe(200)
    const body = JSON.parse(response.text)
    expect(body.location).toEqual({ directory: "/home/studio" })
    expect(body.data.map((row: { id: string }) => row.id)).toEqual(["rhobear", "anthropic", "unknown-provider"])
    expect(body.data[0]).toEqual({ id: "rhobear", name: "RHOBEAR", activation: "auto", package: "" })
    // A provider this engine has no name for keeps its id; a fresh server knows none.
    expect(typeof body.data[1].name).toBe("string")
    expect(body.data[2]).toEqual({
      id: "unknown-provider",
      name: "unknown-provider",
      activation: "auto",
      package: "",
    })
    for (const row of body.data) {
      expect(row).not.toHaveProperty("settings")
      expect(row).not.toHaveProperty("headers")
      expect(row).not.toHaveProperty("body")
    }
    expect(cloud.seen[0]?.path.startsWith(`/v1/machines/${OTHER}/c/api/model?`)).toBe(true)
    expect(new URL("http://x" + cloud.seen[0]!.path).searchParams.get("location[directory]")).toBe("/home/studio")
  }),
)

it.live("a failed models read is handed on, not turned into makers", () =>
  Effect.gen(function* () {
    const cloud = yield* Effect.acquireRelease(
      Effect.sync(() =>
        standIn((request) =>
          new URL(request.url).pathname.endsWith("/c/api/model")
            ? Response.json({ error: "machine_offline" }, { status: 503 })
            : new Response("", { status: 404 }),
        ),
      ),
      (value) => Effect.sync(() => value.stop()),
    )
    const server = yield* boot({ url: cloud.url })
    const response = yield* read(
      yield* send(server.handler, "GET", `/api/experimental/rhobear/computers/${OTHER}/c/api/provider`),
    )
    expect(response.status).toBe(503)
    expect(JSON.parse(response.text)).toEqual({ error: "machine_offline" })
  }),
)

it.live("a server without a password refuses the list and the door", () =>
  Effect.gen(function* () {
    const cloud = yield* Effect.acquireRelease(
      Effect.sync(() => standIn(() => Response.json({ machines: [] }))),
      (value) => Effect.sync(() => value.stop()),
    )
    const server = yield* boot({ url: cloud.url, password: false })
    const list = yield* read(yield* send(server.handler, "GET", "/api/experimental/rhobear/computers"))
    expect(list.status).toBe(403)
    const door = yield* read(
      yield* send(server.handler, "GET", `/api/experimental/rhobear/computers/${OTHER}/c/api/session`),
    )
    expect(door.status).toBe(403)
    expect(cloud.seen).toHaveLength(0)
  }),
)

it.live("with a password, the door refuses a request without it", () =>
  Effect.gen(function* () {
    const cloud = yield* Effect.acquireRelease(
      Effect.sync(() => standIn(() => Response.json({ machines: [] }))),
      (value) => Effect.sync(() => value.stop()),
    )
    const server = yield* boot({ url: cloud.url })
    const door = yield* read(
      yield* send(server.handler, "GET", `/api/experimental/rhobear/computers/${OTHER}/c/api/session`, {
        auth: false,
      }),
    )
    expect(door.status).toBe(401)
    expect(cloud.seen).toHaveLength(0)
  }),
)

// A phone paired here with six digits was let in to this computer, not to every other one of the account.
it.live("a phone paired with this computer does not reach the others through it", () =>
  Effect.gen(function* () {
    const cloud = yield* Effect.acquireRelease(
      Effect.sync(() => standIn(() => Response.json({ data: [] }))),
      (value) => Effect.sync(() => value.stop()),
    )
    const server = yield* boot({ url: cloud.url })
    const code = JSON.parse((yield* read(yield* send(server.handler, "POST", "/api/pair"))).text).code
    const paired = yield* read(
      yield* send(server.handler, "GET", `/auth/connect/${code}`, {
        auth: false,
        headers: { "user-agent": "okhttp/5.1.0" },
      }),
    )
    const authorization = `Basic ${btoa(`opencode:${JSON.parse(paired.text).token}`)}`
    const phone = { auth: false, headers: { authorization } }
    // The phone is let in to this computer.
    expect((yield* read(yield* send(server.handler, "GET", "/api/session", phone))).status).toBe(200)

    for (const [method, target] of [
      ["GET", "/api/session"],
      ["GET", "/api/provider"],
      ["POST", "/api/session/ses_1/prompt"],
    ] as const) {
      const door = yield* read(
        yield* send(server.handler, method, `/api/experimental/rhobear/computers/${OTHER}/c${target}`, phone),
      )
      expect([target, door.status]).toEqual([target, 403])
    }
    expect(cloud.seen).toHaveLength(0)
  }),
)

it.live("a redirect from the cloud is refused, not handed to the window", () =>
  Effect.gen(function* () {
    const cloud = yield* Effect.acquireRelease(
      Effect.sync(() =>
        standIn(() => new Response("", { status: 302, headers: { location: "https://elsewhere.example.test/" } })),
      ),
      (value) => Effect.sync(() => value.stop()),
    )
    const server = yield* boot({ url: cloud.url })
    const response = yield* read(
      yield* send(server.handler, "GET", `/api/experimental/rhobear/computers/${OTHER}/c/api/session`),
    )
    expect(response.status).toBe(502)
    expect(JSON.parse(response.text)).toEqual({ error: "machine_unreachable" })
  }),
)

it.live(
  "a window that goes away aborts the cloud call",
  () =>
    Effect.gen(function* () {
      const started = Promise.withResolvers<void>()
      const abortedOnce = Promise.withResolvers<void>()
      let aborted = false
      const cloud = yield* Effect.acquireRelease(
        Effect.sync(() =>
          standIn(
            (request) =>
              new Promise<Response>((resolve) => {
                started.resolve()
                request.signal.addEventListener("abort", () => {
                  aborted = true
                  abortedOnce.resolve()
                  resolve(new Response(null, { status: 499 }))
                })
              }),
          ),
        ),
        (value) => Effect.sync(() => value.stop()),
      )
      const server = yield* boot({ url: cloud.url })
      const gone = new AbortController()
      const pending = server.handler(
        new Request(new URL(`/api/experimental/rhobear/computers/${OTHER}/c/api/event`, "http://openrho.local"), {
          headers: { authorization: basic },
          signal: gone.signal,
        }),
      )
      yield* Effect.promise(() => started.promise)
      gone.abort()
      const response = yield* Effect.promise(() => pending)
      expect(response.status).toBe(499)
      // The cloud connection's own end may be torn down a moment after the window's.
      yield* Effect.promise(() => Promise.race([abortedOnce.promise, Bun.sleep(2_000)]))
      expect(aborted).toBe(true)
    }),
  20_000,
)

it.live(
  "events arrive before the answer ends",
  () =>
    Effect.gen(function* () {
      let close: (() => void) | undefined
      const cloud = yield* Effect.acquireRelease(
        Effect.sync(() =>
          standIn(() => {
            const stream = new ReadableStream<Uint8Array>({
              start(controller) {
                controller.enqueue(new TextEncoder().encode("data: one\n\n"))
                close = () => controller.close()
              },
            })
            return new Response(stream, { headers: { "content-type": "text/event-stream" } })
          }),
        ),
        (value) => Effect.sync(() => value.stop()),
      )
      const server = yield* boot({ url: cloud.url })
      const response = yield* Effect.promise(() =>
        server.handler(
          new Request(new URL(`/api/experimental/rhobear/computers/${OTHER}/c/api/event`, "http://openrho.local"), {
            headers: { authorization: basic },
          }),
        ),
      )
      const reader = response.body!.getReader()
      const first = yield* Effect.promise(() => reader.read())
      expect(new TextDecoder().decode(first.value)).toBe("data: one\n\n")
      close!()
      yield* Effect.promise(() => reader.cancel())
    }),
  20_000,
)

// The cloud's relay hands on a short list of headers, so the walls a computer gave its file are lost on the way.
it.live("a file of another computer gets its walls at this door, whatever comes back", () =>
  Effect.gen(function* () {
    const cloud = yield* Effect.acquireRelease(
      Effect.sync(() =>
        standIn((request) => {
          const headers = { "content-type": "text/html", etag: '"one"' }
          if (request.headers.get("if-none-match")) return new Response(null, { status: 304, headers })
          if (new URL(request.url).pathname.endsWith("/loose.html"))
            return new Response("<script></script>", {
              headers: {
                ...headers,
                "content-disposition": "inline",
                "content-security-policy": "default-src *",
                "referrer-policy": "unsafe-url",
              },
            })
          return new Response("<script></script>", { headers })
        }),
      ),
      (value) => Effect.sync(() => value.stop()),
    )
    const server = yield* boot({ url: cloud.url })
    const door = `/api/experimental/rhobear/computers/${OTHER}/c`
    const answers = [
      yield* send(server.handler, "GET", `${door}/api/fs/read/page.html`),
      yield* send(server.handler, "GET", `${door}/api/fs/read/loose.html`),
      yield* send(server.handler, "GET", `${door}/api/fs/read/page.html`, { headers: { "if-none-match": '"one"' } }),
      yield* send(server.handler, "GET", `${door}/api/experimental/media/${"a".repeat(64)}`),
      yield* send(server.handler, "GET", `${door}/api/session`),
    ]
    expect(answers.map((answer) => answer.status)).toEqual([200, 200, 304, 200, 200])
    for (const answer of answers) {
      expect(answer.headers.get("content-security-policy")).toBe(ContentHeaders.CONTENT_SECURITY_POLICY)
      expect(answer.headers.get("content-disposition")).toBe("attachment")
      expect(answer.headers.get("referrer-policy")).toBe("no-referrer")
      expect(answer.headers.get("x-content-type-options")).toBe("nosniff")
    }
    expect(yield* Effect.promise(() => answers[0]!.text())).toBe("<script></script>")
  }),
)
