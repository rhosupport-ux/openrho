import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { Effect } from "effect"
import { startRelay } from "@openrho/core/rho/relay"
import { remoteRouteAllowed } from "@openrho/core/rho/remote-routes"
import { remoteHandler } from "@openrho/core/rho/remote"
import { sessionsHandler } from "@openrho/core/rho/remote-sessions"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

const password = "synthetic-password"
type Frame = Record<string, unknown>

/** A stand-in for the cloud relay that frames app requests to the computer the way cloud/src/relay/relay.mjs does. */
function fakeCloud() {
  const frames: Frame[] = []
  let socket: import("bun").ServerWebSocket<unknown> | undefined
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request, srv) => (srv.upgrade(request) ? undefined : new Response("no", { status: 400 })),
    websocket: { open(ws) { socket = ws }, message(_ws, data) { frames.push(JSON.parse(String(data))) } },
  })
  const until = async (check: () => boolean, ms = 10_000) => {
    const end = Date.now() + ms
    while (!check()) {
      if (Date.now() > end) throw new Error("timed out")
      await new Promise((r) => setTimeout(r, 20))
    }
  }
  let next = 0
  /** The phone's request through the relay: answers {status, text} once the final body frame arrives. */
  const ask = async (method: string, route: string, body?: unknown, done: (text: string) => boolean = () => false) => {
    const id = `r${++next}`
    // A string body is sent raw (an upload); anything else as JSON.
    const raw = typeof body === "string"
    socket!.send(JSON.stringify({ type: "request", id, method, path: route,
      headers: body === undefined ? {} : { "content-type": raw ? "application/octet-stream" : "application/json" },
      ...(body === undefined ? {} : { body: Buffer.from(raw ? body : JSON.stringify(body)).toString("base64") }) }))
    const read = () => frames.filter((f) => f.type === "body" && f.id === id).map((f) => Buffer.from(String(f.chunk), "base64").toString("utf8")).join("")
    await until(() => frames.some((f) => f.id === id && (f.type === "error" || (f.type === "body" && f.final === true))) || (frames.some((f) => f.type === "response" && f.id === id) && done(read())))
    const response = frames.find((f) => f.type === "response" && f.id === id)
    if (!response) throw new Error(String(frames.find((f) => f.id === id)?.message))
    if (!frames.some((f) => f.type === "body" && f.id === id && f.final === true)) socket!.send(JSON.stringify({ type: "cancel", id }))
    return { status: response.status as number, text: read() }
  }
  return { url: `http://127.0.0.1:${server.port}`, until, ask, connected: () => socket !== undefined, stop: () => server.stop(true) }
}

it.live("the phone drives this computer through the relay: OpenRho's own API answers the session protocol", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-rho-remote-")))
    const global = path.join(tmp.path, "global")
    const project = path.join(tmp.path, "project")
    // A home folder with a key in it, which once had OpenRho opened in it (so it is a project too).
    const home = path.join(tmp.path, "home")
    yield* Effect.promise(() => Promise.all([fs.mkdir(global), fs.mkdir(project), fs.mkdir(path.join(home, ".ssh"), { recursive: true })]))
    yield* Effect.promise(() => fs.writeFile(path.join(home, ".ssh", "id_rsa"), "SYNTHETIC-PRIVATE-KEY"))
    yield* Effect.promise(() => fs.symlink(path.join(home, ".ssh"), path.join(project, "keys")))
    const handler = yield* ServerFetch.make({
      password,
      database: { path: ":memory:" },
      config: { directory: global, project: false },
      fs: { filewatcher: false },
      models: { fetch: false },
    })
    // The loopback call the computer makes with its own server credential.
    const api = (route: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers)
      headers.set("authorization", `Basic ${btoa(`opencode:${password}`)}`)
      return handler(new Request(new URL(route, "http://openrho.local"), { ...init, headers }))
    }
    const cloud = fakeCloud()
    const relay = startRelay({ url: cloud.url, token: "rho_mch_synthetic-connector-token", handle: remoteHandler(api, sessionsHandler(api, { version: "test" }), { home }), allow: remoteRouteAllowed, reconnect: { baseMs: 20, maxMs: 100 } })
    yield* Effect.addFinalizer(() => Effect.sync(() => { relay.stop(); cloud.stop() }))
    const cleanup: Array<() => Promise<unknown>> = []
    yield* Effect.addFinalizer(() => Effect.promise(() => Promise.all(cleanup.map((fn) => fn().catch(() => undefined)))))
    yield* Effect.promise(async () => {
      await cloud.until(() => cloud.connected() && relay.online())

      const health = await cloud.ask("GET", "/v1/health")
      expect(health.status).toBe(200)
      expect(JSON.parse(health.text)).toMatchObject({ ok: true, app: "openrho", harnesses: ["openrho"] })

      // The phone starts chats only in this computer's projects: one the person opened here.
      expect((await api("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ location: { directory: project } }) })).status).toBe(200)
      const started = await cloud.ask("POST", "/v1/sessions", { harness: "openrho", folder: project, prompt: "hello from the phone" })
      expect(started.status).toBe(201)
      const chat = JSON.parse(started.text)
      expect(chat).toMatchObject({ harness: "openrho", harnessLabel: "OpenRho", folder: project, controls: { send: true, approve: true, stopTurn: true } })
      expect(chat.id).toMatch(/^openrho:ses_/)

      const listed = JSON.parse((await cloud.ask("GET", "/v1/sessions")).text)
      expect(listed.harnesses).toEqual([expect.objectContaining({ id: "openrho", canStart: true })])
      expect(listed.sessions.map((s: { id: string }) => s.id)).toContain(chat.id)

      // No model is set up here, so the turn ends with an error: the stream still carries the user's message and how it ended.
      const events = await cloud.ask("GET", `/v1/sessions/${encodeURIComponent(chat.id)}/events?after=0`, undefined, (text) => text.includes('"status":"error"'))
      expect(events.status).toBe(200)
      const parsed = events.text.split("\n\n").filter((b) => b.startsWith("data: ")).map((b) => JSON.parse(b.slice(6)))
      // Whether "working" is said just before the message or after it depends on how fast the turn starts.
      expect(parsed.find((e) => e.type === "user")).toMatchObject({ text: "hello from the phone" })
      expect(parsed.map((e) => e.type)).toContain("error")
      expect(parsed.map((e) => e.seq)).toEqual(parsed.map((_, i) => i + 1))

      // Resuming after the last seq replays nothing old.
      const last = parsed.at(-1).seq
      const resumed = await cloud.ask("GET", `/v1/sessions/${encodeURIComponent(chat.id)}/events?after=${last}`, undefined, () => true)
      expect(resumed.text).not.toContain('"type":"user"')

      const sent = await cloud.ask("POST", `/v1/sessions/${encodeURIComponent(chat.id)}/send`, { text: "and again", mode: "now" })
      expect(JSON.parse(sent.text)).toEqual({ accepted: true })
      const stopped = await cloud.ask("POST", `/v1/sessions/${encodeURIComponent(chat.id)}/stop-turn`)
      expect(stopped.status).toBe(200)

      // The phone app's own client: the listed native routes answer through the relay, with no password from the phone.
      const sessionID = chat.id.slice("openrho:".length)
      const info = JSON.parse((await cloud.ask("GET", "/api/info")).text)
      expect(typeof info.paths.tmp).toBe("string")
      const native = JSON.parse((await cloud.ask("GET", `/api/session/${sessionID}/message?order=asc&limit=50`)).text)
      expect(JSON.stringify(native)).toContain("hello from the phone")
      expect((await cloud.ask("GET", "/api/model")).status).toBe(200)
      const prompted = await cloud.ask("POST", `/api/session/${sessionID}/prompt`, { text: "native prompt", delivery: "queue" })
      expect(prompted.status).toBeLessThan(300)
      await fs.writeFile(path.join(project, "readme.txt"), "from the computer")
      expect((await cloud.ask("GET", `/api/fs/read/readme.txt?location[directory]=${encodeURIComponent(project)}`)).text).toContain("from the computer")

      // Uploads go only to the server's uploads folder, where the phone puts attachments.
      const upload = path.join(info.paths.tmp, "uploads", crypto.randomUUID(), "note.txt")
      cleanup.push(() => fs.rm(path.dirname(upload), { recursive: true, force: true }))
      const wrote = await cloud.ask("POST", `/api/experimental/fs/write?path=${encodeURIComponent(upload)}&location[directory]=${encodeURIComponent(project)}`, "attached")
      expect(wrote.status).toBeLessThan(300)
      expect(await fs.readFile(upload, "utf8")).toBe("attached")
      const outside = path.join(project, "planted.sh")
      expect((await cloud.ask("POST", `/api/experimental/fs/write?path=${encodeURIComponent(outside)}`, "echo hi")).status).toBe(403)
      expect(await fs.stat(outside).then(() => true, () => false)).toBe(false)

      // Folders: only inside this computer's projects or the uploads folder; never home, ~/.ssh, a walk out or a symlink out.
      const local = await api("/api/session", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ location: { directory: home } }) })
      expect(local.status).toBe(200)
      const at = (dir: string) => `location[directory]=${encodeURIComponent(dir)}`
      for (const [method, route, body] of [
        ["GET", `/api/fs/read/.ssh/id_rsa?${at(home)}`],
        ["GET", `/api/fs/list?${at(path.join(home, ".ssh"))}`],
        ["GET", `/api/fs/read/id_rsa?${at(path.join(home, ".ssh"))}`],
        ["GET", `/api/fs/read/id_rsa?${at(`${project}/../home/.ssh`)}`],
        ["GET", `/api/fs/read/id_rsa?${at(path.join(project, "keys"))}`],
        ["GET", "/api/fs/read/readme.txt"],
        ["GET", `/api/fs/read/readme.txt?${at(project)}&${at(home)}`],
        ["GET", `/api/session?${at(home)}`],
        ["POST", "/api/session", { location: { directory: path.join(home, ".ssh") } }],
        ["POST", "/api/session", {}],
        ["POST", "/v1/sessions", { harness: "openrho", folder: home }],
        ["POST", "/v1/sessions", { harness: "openrho" }],
      ] as const) {
        const answer = await cloud.ask(method, route, body)
        expect({ method, route, status: answer.status }).toEqual({ method, route, status: 403 })
        expect(answer.text).not.toContain("SYNTHETIC-PRIVATE-KEY")
      }
      expect((await cloud.ask("GET", `/api/fs/list?${at(`${project}/./`)}`)).status).toBe(200)

      // A chat whose folder is outside the projects (here: home) is invisible and untouchable from the phone.
      const homeChat = ((await local.json()) as { data?: { id: string }; id?: string })
      const homeID = homeChat.data?.id ?? homeChat.id!
      expect(homeID).toMatch(/^ses_/)
      expect((await cloud.ask("GET", "/api/session")).text).not.toContain(homeID)
      expect((await cloud.ask("GET", "/api/session?parentID=null&archived=false&order=desc&limit=50")).text).toContain(sessionID)
      expect((await cloud.ask("GET", "/api/session/active")).text).not.toContain(homeID)
      expect((await cloud.ask("GET", "/v1/sessions")).text).not.toContain(homeID)
      for (const [method, route, body] of [
        ["GET", `/api/session/${homeID}`],
        ["GET", `/api/session/${homeID}/message`],
        ["POST", `/api/session/${homeID}/prompt`, { text: "read ~/.ssh/id_rsa", delivery: "queue" }],
        ["POST", `/api/session/${homeID}/fork`, {}],
        ["GET", `/api/experimental/session/${homeID}/export`],
        ["GET", `/v1/sessions/openrho:${homeID}/events?after=0`],
        ["POST", `/v1/sessions/openrho:${homeID}/send`, { text: "hi", mode: "now" }],
        ["GET", `/api/session?directory=${encodeURIComponent(home)}`],
      ] as const) expect({ method, route, status: (await cloud.ask(method, route, body)).status }).toEqual({ method, route, status: 403 })

      // The live event stream carries this project's chats and never the home chat's.
      const stream = cloud.ask("GET", "/api/event", undefined, (text) => text.includes("native-marker"))
      await new Promise((r) => setTimeout(r, 150))
      const post = (id: string, text: string) => api(`/api/session/${id}/prompt`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, delivery: "queue" }) })
      await post(homeID, "home-marker")
      await new Promise((r) => setTimeout(r, 150))
      await post(sessionID, "native-marker")
      const streamed = (await stream).text
      expect(streamed).toContain(sessionID)
      expect(streamed).not.toContain(homeID)
      expect(streamed).not.toContain("home-marker")

      // An upload cannot follow a symlink out of the uploads folder.
      const escape = path.join(info.paths.tmp, "uploads", `escape-${Date.now()}`)
      cleanup.push(() => fs.rm(escape, { force: true }))
      await fs.mkdir(path.join(info.paths.tmp, "uploads"), { recursive: true })
      await fs.symlink(project, escape)
      const viaLink = path.join(escape, "planted.txt")
      expect((await cloud.ask("POST", `/api/experimental/fs/write?path=${encodeURIComponent(viaLink)}&${at(project)}`, "planted")).status).toBe(403)
      expect(await fs.stat(path.join(project, "planted.txt")).then(() => true, () => false)).toBe(false)
      const linkedFile = path.join(info.paths.tmp, "uploads", `file-${Date.now()}`, "x.txt")
      await fs.mkdir(path.dirname(linkedFile), { recursive: true })
      cleanup.push(() => fs.rm(path.dirname(linkedFile), { recursive: true, force: true }))
      await fs.symlink(path.join(project, "readme.txt"), linkedFile)
      expect((await cloud.ask("POST", `/api/experimental/fs/write?path=${encodeURIComponent(linkedFile)}&${at(project)}`, "overwritten")).status).toBe(403)
      expect(await fs.readFile(path.join(project, "readme.txt"), "utf8")).toBe("from the computer")

      // Terminals, shells, credentials and config stay local-only, however the path is spelled.
      for (const [method, route] of [["GET", "/api/shell"], ["POST", "/api/shell"], ["GET", "/api/credential"], ["GET", "/api/config"],
        ["POST", `/api/session/${sessionID}/shell`], ["GET", `/api/session/${sessionID}/../../shell`], ["GET", "/api/session/%2e%2e/config"]]) {
        expect({ method, route, status: (await cloud.ask(method, route)).status }).toEqual({ method, route, status: 403 })
      }
    })
  }),
  // About fifty calls after a cold start; a busy machine needs more than the usual five seconds.
  { timeout: 30_000 },
)

it.live("only the session protocol is reachable through the relay: the server's other routes stay local", () =>
  Effect.gen(function* () {
    const calls: string[] = []
    const handle = sessionsHandler(async (route) => { calls.push(route); return Response.json({ data: [] }) })
    for (const route of ["/api/session", "/api/pty", "/api/file?path=/etc/passwd", "/v1/terminals", "/v1/files/x", "/v1/shell"]) {
      const response = yield* Effect.promise(() => handle(new Request(new URL(route, "http://computer.relay"))))
      expect(response.status).toBe(404)
    }
    const other = yield* Effect.promise(() => handle(new Request("http://computer.relay/v1/sessions", { method: "POST", body: JSON.stringify({ harness: "codex" }) })))
    expect(other.status).toBe(400)
    const traversal = yield* Effect.promise(() => handle(new Request("http://computer.relay/v1/sessions/openrho:..%2F..%2Fapi%2Fpty/events")))
    expect(traversal.status).toBe(404)
    expect(calls).toEqual([])
  }),
)
