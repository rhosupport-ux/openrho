import { afterEach, expect, test } from "bun:test"
import type { ServerWebSocket } from "bun"
import { startRelay, type Relay } from "../src/rho/relay"

// A stand-in for the cloud relay (cloud/src/relay/relay.mjs): it takes the connector's socket at /v1/relay/connect
// with its Bearer token and speaks the same JSON frames.
type Frame = Record<string, unknown>
function fakeCloud() {
  const sockets: ServerWebSocket<unknown>[] = []
  const frames: Frame[] = []
  const auths: string[] = []
  let refuse = false
  const waiters: Array<() => void> = []
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request, srv) {
      if (new URL(request.url).pathname !== "/v1/relay/connect") return new Response("no", { status: 404 })
      auths.push(request.headers.get("authorization") ?? "")
      if (refuse) return new Response("unauthorized", { status: 401 })
      return srv.upgrade(request) ? undefined : new Response("upgrade failed", { status: 400 })
    },
    websocket: {
      open(ws) { sockets.push(ws); waiters.splice(0).forEach((w) => w()) },
      message(_ws, data) { frames.push(JSON.parse(String(data))); waiters.splice(0).forEach((w) => w()) },
      close() { waiters.splice(0).forEach((w) => w()) },
    },
  })
  const until = async (check: () => boolean, ms = 5000) => {
    const end = Date.now() + ms
    while (!check()) {
      if (Date.now() > end) throw new Error("timed out")
      await Promise.race([new Promise<void>((r) => waiters.push(r)), new Promise((r) => setTimeout(r, 25))])
    }
  }
  return {
    url: `http://127.0.0.1:${server.port}`,
    sockets, frames, auths, until,
    set refuse(value: boolean) { refuse = value },
    send: (frame: Frame) => sockets.at(-1)!.send(JSON.stringify(frame)),
    stop: () => server.stop(true),
  }
}

const relays: Relay[] = []
const clouds: Array<ReturnType<typeof fakeCloud>> = []
afterEach(() => { relays.splice(0).forEach((r) => r.stop()); clouds.splice(0).forEach((c) => c.stop()) })
const fast = { baseMs: 20, maxMs: 100 }
function begin(cloud: ReturnType<typeof fakeCloud>, handle: (request: Request) => Promise<Response>, extra: Partial<Parameters<typeof startRelay>[0]> = {}) {
  const relay = startRelay({ url: cloud.url, token: "rho_mch_synthetic-connector-token", handle, reconnect: fast, ...extra })
  relays.push(relay)
  return relay
}
const body = (frames: Frame[], id: string) =>
  Buffer.concat(frames.filter((f) => f.type === "body" && f.id === id).map((f) => Buffer.from(String(f.chunk), "base64"))).toString("utf8")

test("dials /v1/relay/connect outbound with the computer's Bearer token and says what it is", async () => {
  const cloud = fakeCloud(); clouds.push(cloud)
  const relay = begin(cloud, async () => new Response("unused"), { hello: () => ({ type: "machine", os: "linux", harnesses: ["openrho"], version: "2.5.1" }) })
  await cloud.until(() => cloud.frames.some((f) => f.type === "machine"))
  expect(cloud.auths).toEqual(["Bearer rho_mch_synthetic-connector-token"])
  expect(cloud.frames[0]).toEqual({ type: "machine", os: "linux", harnesses: ["openrho"], version: "2.5.1" })
  expect(relay.online()).toBe(true)
})

test("a relayed request round-trips through the handler: response, body chunks, final", async () => {
  const cloud = fakeCloud(); clouds.push(cloud)
  const seen: Array<{ method: string; path: string; auth: string | null; type: string | null; body: string }> = []
  begin(cloud, async (request) => {
    const url = new URL(request.url)
    seen.push({ method: request.method, path: url.pathname + url.search, auth: request.headers.get("authorization"), type: request.headers.get("content-type"), body: await request.text() })
    return Response.json({ id: "openrho:ses_1", status: "working" }, { status: 201, headers: { "x-internal": "kept-out" } })
  })
  await cloud.until(() => cloud.sockets.length === 1)
  cloud.send({ type: "request", id: "r1", method: "POST", path: "/v1/sessions?x=1", headers: { "content-type": "application/json", authorization: "Bearer app-session" }, body: Buffer.from(JSON.stringify({ harness: "openrho", prompt: "hi" })).toString("base64") })
  await cloud.until(() => cloud.frames.some((f) => f.type === "body" && f.final === true))
  expect(seen).toEqual([{ method: "POST", path: "/v1/sessions?x=1", auth: null, type: "application/json", body: '{"harness":"openrho","prompt":"hi"}' }])
  const response = cloud.frames.find((f) => f.type === "response")!
  expect(response.id).toBe("r1")
  expect(response.status).toBe(201)
  expect((response.headers as Record<string, string>)["content-type"]).toContain("application/json")
  expect(JSON.parse(body(cloud.frames, "r1"))).toEqual({ id: "openrho:ses_1", status: "working" })
})

test("a streamed answer (server-sent events) is sent as it is written, before the stream ends", async () => {
  const cloud = fakeCloud(); clouds.push(cloud)
  let push!: (text: string) => void
  let end!: () => void
  begin(cloud, async () => new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      push = (text) => controller.enqueue(new TextEncoder().encode(text))
      end = () => controller.close()
    },
  }), { headers: { "content-type": "text/event-stream" } }))
  await cloud.until(() => cloud.sockets.length === 1)
  cloud.send({ type: "request", id: "s1", method: "GET", path: "/v1/sessions/openrho:ses_1/events", headers: {} })
  await cloud.until(() => cloud.frames.some((f) => f.type === "response"))
  push('data: {"type":"assistant","text":"hello"}\n\n')
  await cloud.until(() => body(cloud.frames, "s1").includes("hello"))
  expect(cloud.frames.some((f) => f.type === "body" && f.final === true)).toBe(false)
  end()
  await cloud.until(() => cloud.frames.some((f) => f.type === "body" && f.id === "s1" && f.final === true))
})

test("a cancel frame aborts the request the handler is serving", async () => {
  const cloud = fakeCloud(); clouds.push(cloud)
  let aborted = false
  begin(cloud, async (request) => {
    request.signal.addEventListener("abort", () => { aborted = true })
    return new Response(new ReadableStream({ start() {} }), { headers: { "content-type": "text/event-stream" } })
  })
  await cloud.until(() => cloud.sockets.length === 1)
  cloud.send({ type: "request", id: "c1", method: "GET", path: "/v1/sessions/x/events", headers: {} })
  await cloud.until(() => cloud.frames.some((f) => f.type === "response"))
  cloud.send({ type: "cancel", id: "c1" })
  await cloud.until(() => aborted)
})

test("a handler that throws answers an error frame for that request", async () => {
  const cloud = fakeCloud(); clouds.push(cloud)
  begin(cloud, async () => { throw new Error("broken") })
  await cloud.until(() => cloud.sockets.length === 1)
  cloud.send({ type: "request", id: "e1", method: "GET", path: "/v1/health", headers: {} })
  await cloud.until(() => cloud.frames.some((f) => f.type === "error"))
  expect(cloud.frames.find((f) => f.type === "error")).toEqual({ type: "error", id: "e1", message: "broken" })
})

test("answers the cloud's ping with a pong", async () => {
  const cloud = fakeCloud(); clouds.push(cloud)
  begin(cloud, async () => new Response(""))
  await cloud.until(() => cloud.sockets.length === 1)
  cloud.send({ type: "ping" })
  await cloud.until(() => cloud.frames.some((f) => f.type === "pong"))
})

test("reconnects with backoff after the socket drops", async () => {
  const cloud = fakeCloud(); clouds.push(cloud)
  const states: string[] = []
  const relay = begin(cloud, async () => new Response(""), { onState: (s) => states.push(s) })
  await cloud.until(() => cloud.sockets.length === 1)
  cloud.sockets[0].close(1011, "drop")
  await cloud.until(() => cloud.sockets.length === 2 && relay.online())
  expect(cloud.auths.length).toBe(2)
  expect(states).toEqual(["online", "offline", "online"])
})

test("stopping it (the off switch) closes the socket and never dials again", async () => {
  const cloud = fakeCloud(); clouds.push(cloud)
  const relay = begin(cloud, async () => new Response(""))
  await cloud.until(() => cloud.sockets.length === 1 && relay.online())
  relay.stop()
  await cloud.until(() => cloud.sockets[0].readyState === 3)
  await new Promise((r) => setTimeout(r, 250))
  expect(cloud.auths.length).toBe(1)
  expect(relay.online()).toBe(false)
})

test("a socket the cloud refuses before it opens is reported, so the computer can check whether it was removed", async () => {
  const cloud = fakeCloud(); clouds.push(cloud)
  cloud.refuse = true
  let refused = 0
  begin(cloud, async () => new Response(""), { onRefused: () => { refused++ } })
  await cloud.until(() => refused > 0)
})

test("the gate sees the raw path, before dot segments are tidied, and a refusal is 403 machine_scope", async () => {
  const cloud = fakeCloud(); clouds.push(cloud)
  const seen: string[] = []
  begin(cloud, async (request) => { seen.push(new URL(request.url).pathname); return new Response("ok") }, {
    allow: (method, path) => { seen.push(`gate ${method} ${path}`); return path === "/api/info" },
  })
  await cloud.until(() => cloud.sockets.length === 1)
  cloud.send({ type: "request", id: "r1", method: "get", path: "/api/session/../info?x=1", headers: {} })
  cloud.send({ type: "request", id: "r2", method: "GET", path: "/api/info?x=1", headers: {} })
  await cloud.until(() => ["r1", "r2"].every((id) => cloud.frames.some((f) => f.type === "body" && f.id === id && f.final === true)))
  expect(cloud.frames.find((f) => f.type === "response" && f.id === "r1")).toMatchObject({ status: 403 })
  expect(JSON.parse(body(cloud.frames, "r1"))).toEqual({ error: "machine_scope" })
  expect(cloud.frames.find((f) => f.type === "response" && f.id === "r2")).toMatchObject({ status: 200 })
  expect(seen).toEqual(["gate GET /api/session/../info", "gate GET /api/info", "/api/info"])
})

test("closing on purpose says why, as the last thing it says; an ordinary stop says nothing", async () => {
  const cloud = fakeCloud(); clouds.push(cloud)
  const relay = begin(cloud, async () => new Response("unused"), { hello: () => ({ type: "machine", goodbye: true }) })
  await cloud.until(() => cloud.frames.length === 1)
  await relay.stop("closed")
  expect(cloud.frames).toEqual([{ type: "machine", goodbye: true }, { type: "goodbye", reason: "closed" }])

  const quiet = begin(cloud, async () => new Response("unused"), { hello: () => ({ type: "machine", goodbye: true }) })
  await cloud.until(() => cloud.frames.length === 3)
  await quiet.stop()
  await new Promise((r) => setTimeout(r, 50))
  expect(cloud.frames.length).toBe(3)
})

test("a goodbye nobody answers holds the end up for half a second at most", async () => {
  const sent: string[] = []
  const listeners = new Map<string, () => void>()
  const relay = startRelay({
    url: "https://cloud.example.test", token: "synthetic", handle: async () => new Response("unused"),
    connect: () => ({ readyState: 1, bufferedAmount: 0, send: (data: string) => void sent.push(data), close: () => {}, addEventListener: (name: string, run: () => void) => void listeners.set(name, run) }) as never,
  })
  listeners.get("open")!()
  const from = Date.now()
  await relay.stop("switched_off")
  expect(Date.now() - from).toBeLessThan(900)
  expect(sent.map((data) => JSON.parse(data))).toEqual([{ type: "goodbye", reason: "switched_off" }])
})
