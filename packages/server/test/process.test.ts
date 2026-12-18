import { expect } from "bun:test"
import { Effect, Option } from "effect"
import { mkdtemp, rm } from "node:fs/promises"
import { createConnection } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http"
import { OpenCode } from "../../client/src/promise/index"
import { it } from "../../core/test/lib/effect"
import { ServerAuth } from "../src/auth"
import { ServerProcess } from "../src/process"

it.live("authenticates API requests behind the frontend transform while allowing browser preflight", () =>
  Effect.gen(function* () {
    const fallback = "fallback".repeat(256)
    const server = yield* ServerProcess.start<never, never>(
      {
        hostname: "127.0.0.1",
        port: 0,
        password: "secret",
        cors: ["http://192.168.1.10:3001", "https://example.com"],
        app: { version: "test-version" },
        database: { path: ":memory:" },
      },
      undefined,
      (api) =>
        Effect.gen(function* () {
          const request = yield* HttpServerRequest.HttpServerRequest
          const url = new URL(request.url, "http://localhost")
          if (url.pathname === "/api" || url.pathname.startsWith("/api/") || url.pathname === "/openapi.json")
            return yield* api
          return HttpServerResponse.raw(fallback, { contentType: "text/plain" })
        }),
    )
    const response = yield* Effect.promise(() =>
      fetch(new URL("/api/info", HttpServer.formatAddress(server.address)), {
        method: "OPTIONS",
        headers: {
          origin: "http://localhost:3000",
          "access-control-request-method": "GET",
          "access-control-request-headers": "authorization",
        },
      }),
    )

    expect(response.status).toBe(204)
    expect(response.headers.get("access-control-allow-origin")).toBe("http://localhost:3000")
    expect(response.headers.get("access-control-allow-headers")).toBe("authorization")

    const status = yield* Effect.promise(() =>
      fetch(new URL("/api/info", HttpServer.formatAddress(server.address)), {
        headers: {
          authorization: `Basic ${btoa("opencode:secret")}`,
          origin: "http://localhost:3000",
        },
      }),
    )

    expect(status.status).toBe(200)
    expect(status.headers.get("access-control-allow-origin")).toBe("http://localhost:3000")
    expect(yield* Effect.promise(() => status.json())).toMatchObject({ version: "test-version" })

    yield* Effect.forEach(
      ["http://192.168.1.10:3001", "https://example.com", "https://untrusted.example.com"],
      (origin) =>
        Effect.gen(function* () {
          const allowed = origin === "https://untrusted.example.com" ? null : origin
          const preflight = yield* Effect.promise(() =>
            fetch(new URL("/api/info", HttpServer.formatAddress(server.address)), {
              method: "OPTIONS",
              headers: {
                origin,
                "access-control-request-method": "GET",
                "access-control-request-headers": "authorization",
              },
            }),
          )
          expect(preflight.status).toBe(204)
          expect(preflight.headers.get("access-control-allow-origin")).toBe(allowed)

          const status = yield* Effect.promise(() =>
            fetch(new URL("/api/info", HttpServer.formatAddress(server.address)), {
              headers: { origin, authorization: `Basic ${btoa("opencode:secret")}` },
            }),
          )
          expect(status.status).toBe(200)
          expect(status.headers.get("access-control-allow-origin")).toBe(allowed)
          yield* Effect.promise(() => status.arrayBuffer())

          const denied = yield* Effect.promise(() =>
            fetch(new URL("/api/info", HttpServer.formatAddress(server.address)), { headers: { origin } }),
          )
          expect(denied.status).toBe(401)
          expect(denied.headers.get("access-control-allow-origin")).toBe(allowed)
          yield* Effect.promise(() => denied.arrayBuffer())
        }),
    )

    const event = yield* Effect.promise(() =>
      fetch(new URL("/api/event", HttpServer.formatAddress(server.address)), {
        headers: {
          "accept-encoding": "br",
          authorization: `Basic ${btoa("opencode:secret")}`,
        },
      }),
    )
    expect(event.status).toBe(200)
    expect(event.headers.get("content-encoding")).toBeNull()
    const body = event.body
    if (!body) return yield* Effect.die(new Error("Event response has no body"))
    const reader = body.getReader()
    yield* Effect.promise(() => readUntil(reader, "server.connected"))
    yield* server.updateAvailable("2.0.0")
    yield* Effect.promise(() => readUntil(reader, "installation.update-available"))
    yield* server.updated("2.0.0")
    yield* Effect.promise(() => readUntil(reader, "installation.updated"))
    yield* Effect.promise(() => reader.cancel())

    const missing = yield* Effect.promise(() =>
      fetch(new URL("/missing", HttpServer.formatAddress(server.address)), {
        headers: {
          "accept-encoding": "br",
          authorization: `Basic ${btoa("opencode:secret")}`,
        },
      }),
    )
    expect(missing.status).toBe(200)
    expect(missing.headers.get("content-encoding")).toBe("br")
    expect(missing.headers.get("content-type")).toBe("text/plain")
    expect(missing.headers.get("vary")?.toLowerCase()).toContain("accept-encoding")
    expect(yield* Effect.promise(() => missing.text())).toBe(fallback)

    yield* Effect.forEach(["/api", "/api/missing", "/openapi.json"], (pathname) =>
      Effect.gen(function* () {
        const response = yield* Effect.promise(() => fetch(new URL(pathname, HttpServer.formatAddress(server.address))))
        expect(response.status).toBe(401)
        expect(yield* Effect.promise(() => response.json())).toEqual({
          _tag: "UnauthorizedError",
          message: "Authentication required",
        })
      }),
    )

    yield* Effect.forEach(["/", "/workspace/example", "/_assets/app.js", "/icons/icon.svg", "/sw.js"], (pathname) =>
      Effect.gen(function* () {
        yield* Effect.forEach(["GET", "HEAD"], (method) =>
          Effect.gen(function* () {
            yield* Effect.forEach([undefined, `Basic ${btoa("opencode:wrong")}`], (authorization) =>
              Effect.gen(function* () {
                const response = yield* Effect.promise(() =>
                  fetch(new URL(pathname, HttpServer.formatAddress(server.address)), {
                    method,
                    headers: authorization ? { authorization } : undefined,
                  }),
                )
                expect(response.status).toBe(200)
                expect(response.headers.get("www-authenticate")).toBeNull()
                expect(yield* Effect.promise(() => response.text())).toBe(method === "HEAD" ? "" : fallback)
              }),
            )
            const response = yield* Effect.promise(() =>
              fetch(new URL(pathname, HttpServer.formatAddress(server.address)), {
                method,
                headers: { authorization: `Basic ${btoa("opencode:secret")}` },
              }),
            )
            expect(response.status).toBe(200)
            expect(yield* Effect.promise(() => response.text())).toBe(method === "HEAD" ? "" : fallback)
          }),
        )
      }),
    )
  }),
)

it.live("pairing links sign in browsers with a cookie and API clients with a token", () =>
  Effect.gen(function* () {
    const server = yield* ServerProcess.start<never, never>({
      hostname: "127.0.0.1",
      port: 0,
      password: "secret",
      app: { version: "test-version" },
      database: { path: ":memory:" },
      // Pairing reads managed policy, which loads config.
      models: { fetch: false },
    })
    const base = HttpServer.formatAddress(server.address)
    const request = (pathname: string, init?: RequestInit) =>
      Effect.promise(() => fetch(new URL(pathname, base), { redirect: "manual", ...init }))
    const pair = Effect.gen(function* () {
      const response = yield* request("/api/pair", {
        method: "POST",
        headers: { authorization: `Basic ${btoa("opencode:secret")}` },
      })
      expect(response.status).toBe(200)
      return (yield* Effect.promise(() => response.json())) as { code: string; expires_in: number }
    })

    const rejected = yield* request("/api/pair", { method: "POST" })
    expect(rejected.status).toBe(401)
    expect(rejected.headers.get("www-authenticate")).toBe('Basic realm="Secure Area"')
    // A Basic challenge on fetch makes browsers show a native prompt instead of the app's sign-in screen.
    const fetched = yield* request("/api/info", { headers: { "sec-fetch-mode": "cors" } })
    expect(fetched.status).toBe(401)
    expect(fetched.headers.get("www-authenticate")).toBeNull()

    const browser = yield* pair
    expect(browser.expires_in).toBe(300)
    const redirect = yield* request(`/auth/connect/${browser.code}`, { headers: { accept: "text/html" } })
    expect(redirect.status).toBe(302)
    expect(redirect.headers.get("location")).toBe("/")
    const setCookie = redirect.headers.get("set-cookie") ?? ""
    expect(setCookie).toContain(`opencode_session_${new URL(base).port}=`)
    expect(setCookie).toContain("HttpOnly")
    expect(setCookie).toContain("SameSite=Lax")
    expect(setCookie).toContain(`Max-Age=${ServerAuth.SESSION_COOKIE_SECONDS}`)
    const cookie = setCookie.split(";")[0]

    const reused = yield* request(`/auth/connect/${browser.code}`, { headers: { accept: "text/html" } })
    expect(reused.status).toBe(401)
    expect(yield* Effect.promise(() => reused.text())).toContain("opencode pair")

    expect((yield* request("/api/info", { headers: { cookie } })).status).toBe(200)
    expect((yield* request("/api/info", { headers: { cookie, origin: base } })).status).toBe(200)
    expect((yield* request("/api/info", { headers: { cookie, origin: "http://127.0.0.1:1" } })).status).toBe(401)
    expect((yield* request("/api/info", { headers: { cookie: `${cookie}x` } })).status).toBe(401)

    const client = yield* pair
    const redeemed = yield* request(`/auth/connect/${client.code}`)
    expect(redeemed.status).toBe(200)
    const session = (yield* Effect.promise(() => redeemed.json())) as { token: string }
    expect(
      (yield* request("/api/info", { headers: { authorization: `Basic ${btoa(`opencode:${session.token}`)}` } }))
        .status,
    ).toBe(200)
    expect((yield* request(`/auth/connect/${client.code}`)).status).toBe(401)
    expect((yield* request("/auth/connect/unknown")).status).toBe(401)
  }),
)

async function readUntil(reader: ReadableStreamDefaultReader<Uint8Array>, expected: string) {
  while (true) {
    const next = await reader.read()
    if (next.done) throw new Error(`Event stream ended before ${expected}`)
    if (new TextDecoder().decode(next.value).includes(expected)) return
  }
}

it.live("server info lists remote URLs alongside local addresses while they are available", () =>
  Effect.gen(function* () {
    const remote = { urls: ["https://example.opentunnel.xyz"] as ReadonlyArray<string> }
    const server = yield* ServerProcess.start<never, never>(
      { hostname: "127.0.0.1", port: 0, password: "secret", database: { path: ":memory:" } },
      undefined,
      undefined,
      () => remote.urls,
    )
    const base = HttpServer.formatAddress(server.address)
    const info = () =>
      Effect.promise(() =>
        fetch(new URL("/api/info", base), { headers: { authorization: `Basic ${btoa("opencode:secret")}` } }).then(
          (response) => response.json() as Promise<{ urls: ReadonlyArray<string> }>,
        ),
      )

    expect((yield* info()).urls).toEqual([base, "https://example.opentunnel.xyz"])
    remote.urls = []
    expect((yield* info()).urls).toEqual([base])
  }),
)

const auth = { authorization: `Basic ${btoa("opencode:secret")}` }

// An attached client holds an event stream open; the service counts those as its clients.
const attach = (base: string) =>
  Effect.promise(async () => {
    const controller = new AbortController()
    const response = await fetch(new URL("/api/event", base), { headers: auth, signal: controller.signal })
    const reader = response.body!.getReader()
    await reader.read()

    return () => {
      controller.abort()
      reader.cancel().catch(() => undefined)
    }
  })

const clients = (base: string) =>
  Effect.promise(() =>
    fetch(new URL("/api/info", base), { headers: auth }).then(
      (response) => response.json() as Promise<{ clients?: number }>,
    ),
  ).pipe(Effect.map((info) => info.clients))

it.live("server info counts the clients attached by an event stream", () =>
  Effect.gen(function* () {
    const server = yield* ServerProcess.start<never, never>({
      hostname: "127.0.0.1",
      port: 0,
      password: "secret",
      database: { path: ":memory:" },
    })
    const base = HttpServer.formatAddress(server.address)

    expect(yield* clients(base)).toBe(0)
    const detach = yield* attach(base)
    expect(yield* clients(base)).toBe(1)
    detach()
    yield* Effect.promise(async () => {
      for (let tries = 0; tries < 50; tries++) {
        const info = await fetch(new URL("/api/info", base), { headers: auth }).then((r) => r.json())
        if (info.clients === 0) return
        await Bun.sleep(100)
      }
    })
    expect(yield* clients(base)).toBe(0)
  }),
)

// One service serves every RHOBEAR program, so no one program's quit ends it: it ends itself once nothing uses it.
it.live(
  "a background service ends itself once no client has been attached for its idle period",
  () =>
    Effect.gen(function* () {
      const server = yield* ServerProcess.start<never, never>(
        { hostname: "127.0.0.1", port: 0, password: "secret", database: { path: ":memory:" } },
        { onListen: () => Effect.succeed(Effect.void), idle: "400 millis" },
      )
      const base = HttpServer.formatAddress(server.address)
      const detach = yield* attach(base)

      expect(Option.isNone(yield* server.shutdown.pipe(Effect.timeoutOption("1500 millis")))).toBe(true)
      detach()
      expect(Option.isSome(yield* server.shutdown.pipe(Effect.timeoutOption("5 seconds")))).toBe(true)
    }),
  15_000,
)

const release = (base: string, key: string) =>
  Effect.promise(() =>
    fetch(new URL("/api/service/release", base), {
      method: "POST",
      headers: { ...auth, "content-type": "application/json" },
      body: JSON.stringify({ key }),
    }).then((response) => response.json() as Promise<{ released: boolean }>),
  )

it.live(
  "a released background service ends once its last client detaches; another server, or another key, is not released",
  () =>
    Effect.gen(function* () {
      const plain = yield* ServerProcess.start<never, never>({
        hostname: "127.0.0.1",
        port: 0,
        password: "secret",
        database: { path: ":memory:" },
      })
      expect(yield* release(HttpServer.formatAddress(plain.address), "starter-key")).toEqual({ released: false })

      const server = yield* ServerProcess.start<never, never>(
        { hostname: "127.0.0.1", port: 0, password: "secret", database: { path: ":memory:" } },
        { onListen: () => Effect.succeed(Effect.void), idle: "1 hour", releaseKey: "starter-key" },
      )
      const base = HttpServer.formatAddress(server.address)
      const detach = yield* attach(base)

      // Any other authenticated client (a program that lost the start race, a paired device) has the password, not
      // the key the starter handed the service.
      expect(yield* release(base, "another-key")).toEqual({ released: false })
      expect(yield* release(base, "")).toEqual({ released: false })
      detach()
      expect(Option.isNone(yield* server.shutdown.pipe(Effect.timeoutOption("1500 millis")))).toBe(true)
      const again = yield* attach(base)

      expect(yield* release(base, "starter-key")).toEqual({ released: true })
      expect(Option.isNone(yield* server.shutdown.pipe(Effect.timeoutOption("1500 millis")))).toBe(true)
      again()
      expect(Option.isSome(yield* server.shutdown.pipe(Effect.timeoutOption("5 seconds")))).toBe(true)
    }),
  15_000,
)

// A terminal is a client too, though it never opens the event stream: its socket alone keeps the service, idle or
// released, and the service counts it with the event streams.
const unixOnly = process.platform === "win32" ? it.live.skip : it.live

const terminalService = (lifecycle: Omit<ServerProcess.Lifecycle, "onListen">) =>
  Effect.gen(function* () {
    const directory = yield* Effect.acquireRelease(
      Effect.promise(() => mkdtemp(path.join(tmpdir(), "opencode-idle-socket-"))),
      (directory) => Effect.promise(() => rm(directory, { recursive: true, force: true })),
    )
    const server = yield* ServerProcess.start<never, never>(
      {
        hostname: "127.0.0.1",
        port: 0,
        password: "secret",
        database: { path: ":memory:" },
        models: { fetch: false },
        config: { directory, project: false, content: "{}" },
        fs: { filewatcher: false },
      },
      { onListen: () => Effect.succeed(Effect.void), ...lifecycle },
    )
    const base = HttpServer.formatAddress(server.address)
    const client = OpenCode.make({ baseUrl: base, headers: auth })
    const location = { directory }
    // Opens a terminal's socket and resolves once it carries the first output; the result closes it.
    const open = () =>
      Effect.promise(async () => {
        const terminal = await client.pty.create({
          location,
          command: "/bin/sh",
          args: ["-c", "printf 'ready\\n'; cat"],
          cwd: directory,
        })
        const token = await client.pty.connect.token({ location, ptyID: terminal.data.id, "x-opencode-ticket": "1" })
        const url = new URL(`/api/pty/${terminal.data.id}/connect`, base)
        url.protocol = "ws:"
        url.searchParams.set("location[directory]", directory)
        url.searchParams.set("ticket", token.data.ticket)
        const socket = new WebSocket(url)
        await new Promise<void>((resolve, reject) => {
          socket.addEventListener("message", () => resolve(), { once: true })
          socket.addEventListener("error", () => reject(new Error("the terminal socket failed")), { once: true })
        })
        return () => socket.close()
      })
    return { server, base, open, client, location }
  })

unixOnly(
  "a terminal socket alone keeps an idle background service, and is counted as a client",
  () =>
    Effect.gen(function* () {
      const { server, base, open } = yield* terminalService({ idle: "400 millis" })
      const close = yield* open()
      const detach = yield* attach(base)
      const detach2 = yield* attach(base)
      expect(yield* clients(base)).toBe(3)
      detach()
      detach2()

      expect(Option.isNone(yield* server.shutdown.pipe(Effect.timeoutOption("2 seconds")))).toBe(true)
      close()
      expect(Option.isSome(yield* server.shutdown.pipe(Effect.timeoutOption("5 seconds")))).toBe(true)
    }),
  20_000,
)

unixOnly(
  "a terminal socket alone keeps a released background service until it closes",
  () =>
    Effect.gen(function* () {
      const { server, base, open } = yield* terminalService({ idle: "1 hour", releaseKey: "starter-key" })
      const close = yield* open()

      expect(yield* release(base, "starter-key")).toEqual({ released: true })
      expect(Option.isNone(yield* server.shutdown.pipe(Effect.timeoutOption("2 seconds")))).toBe(true)
      close()
      expect(Option.isSome(yield* server.shutdown.pipe(Effect.timeoutOption("5 seconds")))).toBe(true)
    }),
  20_000,
)

// Work a client started over plain requests, with no event stream and no socket, keeps the
// service while it runs: a shell command a polling client started ends neither an idle service nor a released one.
unixOnly(
  "a shell command started without an event stream keeps an idle, released background service until it ends",
  () =>
    Effect.gen(function* () {
      const { server, base, client, location } = yield* terminalService({
        idle: "400 millis",
        releaseKey: "starter-key",
      })
      yield* Effect.promise(() => client.shell.create({ location, command: "sleep 3" }))

      expect(yield* release(base, "starter-key")).toEqual({ released: true })
      expect(Option.isNone(yield* server.shutdown.pipe(Effect.timeoutOption("2 seconds")))).toBe(true)
      expect(Option.isSome(yield* server.shutdown.pipe(Effect.timeoutOption("8 seconds")))).toBe(true)
    }),
  20_000,
)

function rawHttpStatus(port: number, rawTarget: string, extraHeaders = "") {
  return new Promise<number>((resolve, reject) => {
    const socket = createConnection({ host: "127.0.0.1", port })
    let data = ""
    socket.on("connect", () => {
      socket.write(`GET ${rawTarget} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\n${extraHeaders}Connection: close\r\n\r\n`)
    })
    socket.on("data", (chunk) => {
      data += chunk.toString("utf8")
    })
    socket.on("end", () => {
      const match = /^HTTP\/1\.1 (\d{3})/.exec(data)
      if (!match) return reject(new Error(`Unexpected HTTP response: ${JSON.stringify(data.slice(0, 200))}`))
      resolve(Number(match[1]))
    })
    socket.on("error", reject)
  })
}

it.live("rejects raw path-traversal ticket smuggling, //api cross-site bypass, and malformed //host URLs cleanly", () =>
  Effect.gen(function* () {
    const server = yield* ServerProcess.start<never, never>({
      hostname: "127.0.0.1",
      port: 0,
      password: "secret",
      database: { path: ":memory:" },
    })
    const port = Number(new URL(HttpServer.formatAddress(server.address)).port)
    const auth = `Authorization: Basic ${btoa("opencode:secret")}\r\n`

    expect(
      yield* Effect.promise(() =>
        rawHttpStatus(port, "/api/experimental/machine/file/read;path=gpu%3A%2Fetc%2Fpasswd&a=/../read?ticket=1"),
      ),
    ).toBe(401)
    expect(
      yield* Effect.promise(() =>
        rawHttpStatus(port, "/x/%2e%2e/api/experimental/machine/file/read?path=gpu%3A%2Fetc%2Fpasswd&ticket=1"),
      ),
    ).toBe(401)
    expect(yield* Effect.promise(() => rawHttpStatus(port, "//a:b/api/info"))).toBe(401)
    expect(yield* Effect.promise(() => rawHttpStatus(port, "//a:b/api/info", auth))).toBe(404)
    expect(
      yield* Effect.promise(() =>
        rawHttpStatus(port, "//api/info", `${auth}Sec-Fetch-Site: cross-site\r\nSec-Fetch-Mode: navigate\r\n`),
      ),
    ).toBe(403)
  }),
)
