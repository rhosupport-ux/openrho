/**
 * What the phone reaches on this computer through the cloud relay: the RHOBEAR session protocol (rhobear-builds
 * `bridge/src/sessions/routes.mjs`, the one every connector speaks and the cloud's `machineScopeAllowed` lets through),
 * served from OpenRho's own server API on loopback. Only these paths answer; terminals, files, the shell and every
 * other server route stay local:
 *
 *   GET  /v1/health, GET /v1/capabilities
 *   GET  /v1/sessions                     the computer's chats, newest first
 *   POST /v1/sessions                     {harness:'openrho', folder?, prompt?, model?: 'provider/model'}
 *   GET  /v1/sessions/:id/events?after=N  server-sent events: history after seq N, then live
 *   POST /v1/sessions/:id/send            {text, mode?: 'now'|'after'}
 *   POST /v1/sessions/:id/approve         {requestId, decision: 'allow'|'deny'|'allow_always'}
 *   POST /v1/sessions/:id/stop-turn
 *
 * A chat's id is `openrho:<session id>`. Events are derived from the stored messages (the record of truth), each with
 * a stable key, and numbered in the order this process first sends them; a live text fragment (`assistant_delta`)
 * carries the last number and never advances it, so `after` resumes cleanly within one run of the server.
 */

export type Api = (path: string, init?: RequestInit) => Promise<Response>

const HARNESS = { id: "openrho", label: "OpenRho", installed: true, signedIn: true, canStart: true }
const SESSION = /^ses_[A-Za-z0-9]{1,64}$/
const HEARTBEAT_MS = 15_000
const REFRESH_MS = 150
const LOGS_KEPT = 128
const CONTROLS = { send: true, steer: true, approve: true, stopTurn: true, end: false }
const REFRESHING = new Set([
  "session.inbox.delivered", "session.text.ended", "session.reasoning.ended", "session.tool.called",
  "session.tool.success", "session.tool.failed", "session.execution.succeeded", "session.execution.failed",
  "session.execution.interrupted", "session.step.ended", "session.synthetic",
])

type Json = Record<string, unknown>
type Event = Json & { type: string }
type Log = { keys: Set<string>; events: Array<Event & { seq: number; at: number }> }

const json = (status: number, body: unknown) => Response.json(body, { status })
const record = (value: unknown): Json => (value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : {})
const text = (value: unknown) => (typeof value === "string" ? value : "")
const millis = (value: unknown) => (typeof value === "number" ? value : typeof value === "string" ? Date.parse(value) || 0 : 0)
const short = (value: string, max = 200) => (value.length > max ? `${value.slice(0, max - 1)}…` : value)

function nativeId(composite: string) {
  const id = composite.startsWith("openrho:") ? composite.slice("openrho:".length) : composite
  return SESSION.test(id) ? id : undefined
}

/** One line a phone can show for a tool call: its description, or its command, path or first input. */
function toolSummary(name: string, input: Json) {
  for (const key of ["description", "command", "filePath", "path", "pattern", "url", "query"]) {
    if (typeof input[key] === "string" && input[key]) return short(`${name}: ${input[key]}`)
  }
  return name
}

function toolResult(state: Json) {
  const content = Array.isArray(state.content) ? state.content : []
  const first = content.map(record).find((part) => typeof part.text === "string")
  const error = record(state.error)
  return short(text(error.message) || text(first?.text) || text(state.status))
}

/** Every event a stored message stands for, keyed so a re-read never sends one twice. */
export function messageEvents(message: Json): Array<{ key: string; event: Event; at: number }> {
  const id = text(message.id)
  const time = record(message.time)
  const at = millis(time.created)
  if (message.type === "user") return [{ key: id, at, event: { type: "user", text: text(message.text) } }]
  if (message.type === "idle") {
    if (message.outcome === "failed") {
      return [
        { key: `${id}:error`, at, event: { type: "error", message: text(record(message.error).message) || "The turn failed" } },
        { key: id, at, event: { type: "status", status: "error" } },
      ]
    }
    return [{ key: id, at, event: { type: "status", status: "idle" } }]
  }
  if (message.type !== "assistant") return []
  const parts = Array.isArray(message.content) ? message.content.map(record) : []
  const done = millis(time.completed) > 0
  const out: Array<{ key: string; event: Event; at: number }> = []
  parts.forEach((part, index) => {
    // A text or thinking part is final once its message completed or a later part followed it.
    const final = done || index < parts.length - 1
    if (part.type === "text" && final && text(part.text)) out.push({ key: `${id}:${index}:t`, at, event: { type: "assistant", text: text(part.text) } })
    if (part.type === "reasoning" && final && text(part.text)) out.push({ key: `${id}:${index}:r`, at, event: { type: "thinking", text: text(part.text) } })
    if (part.type === "tool") {
      const state = record(part.state)
      const toolId = text(part.id) || `${id}:${index}`
      const name = text(part.name) || "tool"
      out.push({ key: `${id}:${index}:s`, at, event: { type: "tool_start", toolId, name, summary: toolSummary(name, record(state.input)) } })
      if (state.status === "completed" || state.status === "error") {
        out.push({ key: `${id}:${index}:e`, at, event: { type: "tool_end", toolId, ok: state.status === "completed", summary: toolResult(state) } })
      }
    }
  })
  return out
}

function approval(request: Json): { key: string; event: Event; at: number } {
  const resources = Array.isArray(request.resources) ? request.resources.filter((r): r is string => typeof r === "string") : []
  return {
    key: `perm:${text(request.id)}`,
    at: Date.now(),
    event: {
      type: "approval_request",
      requestId: text(request.id),
      summary: short([text(request.action), resources.join(", ")].filter(Boolean).join(": ")),
      ...(text(request.message) ? { detail: text(request.message) } : {}),
    },
  }
}

/** Reads the server-sent events of a response, one parsed `data:` object at a time. */
async function* sse(response: Response, signal: AbortSignal): AsyncGenerator<Json> {
  const reader = response.body?.getReader()
  if (!reader) return
  const cancel = () => { reader.cancel().catch(() => {}) }
  signal.addEventListener("abort", cancel, { once: true })
  const decoder = new TextDecoder()
  let buffer = ""
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return
      buffer += decoder.decode(value, { stream: true })
      for (let end = buffer.indexOf("\n\n"); end !== -1; end = buffer.indexOf("\n\n")) {
        const block = buffer.slice(0, end)
        buffer = buffer.slice(end + 2)
        const data = block.split("\n").filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n")
        if (!data) continue
        try { yield record(JSON.parse(data)) } catch { /* not an event */ }
      }
    }
  } catch { return } finally { signal.removeEventListener("abort", cancel) }
}

export function sessionsHandler(api: Api, options: { version?: string } = {}) {
  const logs = new Map<string, Log>()

  const logOf = (id: string) => {
    let log = logs.get(id)
    if (log) logs.delete(id)
    else log = { keys: new Set(), events: [] }
    logs.set(id, log)
    while (logs.size > LOGS_KEPT) logs.delete(logs.keys().next().value!)
    return log
  }

  const call = async (path: string, init?: RequestInit) => {
    const response = await api(path, init)
    if (response.status === 404) throw Object.assign(new Error("session_not_found"), { status: 404 })
    if (!response.ok) {
      const body = record(await response.json().catch(() => ({})))
      throw Object.assign(new Error(text(body.message) || text(body._tag) || `HTTP ${response.status}`), { status: response.status >= 500 ? 502 : response.status })
    }
    return response.status === 204 ? {} : record(await response.json().catch(() => ({})))
  }
  const post = (path: string, body: unknown) => call(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })

  const active = async () => record((await call("/api/session/active")).data)

  function summary(session: Json, running: Json) {
    const id = text(session.id)
    const time = record(session.time)
    const model = record(session.model)
    return {
      id: `openrho:${id}`,
      harness: HARNESS.id,
      harnessLabel: HARNESS.label,
      title: text(session.title) || "New chat",
      folder: text(record(session.location).directory) || undefined,
      ...(text(model.id) ? { model: [text(model.providerID), text(model.id)].filter(Boolean).join("/") } : {}),
      status: running[id] ? "working" : session.outcome === "failed" ? "error" : "idle",
      startedAt: millis(time.created),
      updatedAt: millis(time.updated),
      lastSeq: logs.get(id)?.events.at(-1)?.seq ?? 0,
      controls: CONTROLS,
    }
  }

  /** Re-reads the chat's messages and pending approvals; returns the events not sent before, numbered. */
  async function refresh(id: string) {
    const log = logOf(id)
    const found: Array<{ key: string; event: Event; at: number }> = []
    let cursor: string | undefined
    for (let page = 0; page < 200; page++) {
      // A cursor carries its page's order, so only the first page names one.
      const body = await call(`/api/session/${id}/message?${cursor ? `cursor=${encodeURIComponent(cursor)}` : "order=asc"}&limit=200`)
      const data = Array.isArray(body.data) ? body.data.map(record) : []
      for (const message of data) found.push(...messageEvents(message))
      cursor = text(record(body.cursor).next) || undefined
      if (!cursor || data.length < 200) break
    }
    const pending = await call(`/api/session/${id}/permission`).catch(() => ({ data: [] }))
    for (const request of Array.isArray(pending.data) ? pending.data.map(record) : []) found.push(approval(request))
    return found.flatMap((item) => add(log, item))
  }

  function add(log: Log, item: { key: string; event: Event; at: number }) {
    if (log.keys.has(item.key)) return []
    log.keys.add(item.key)
    const numbered = { ...item.event, seq: (log.events.at(-1)?.seq ?? 0) + 1, at: item.at }
    log.events.push(numbered)
    return [numbered]
  }

  function events(id: string, after: number, signal: AbortSignal): Response {
    const encoder = new TextEncoder()
    const stream = new ReadableStream<Uint8Array>({
      start: async (controller) => {
        const live = new AbortController()
        const stop = () => { live.abort(); try { controller.close() } catch {} }
        signal.addEventListener("abort", stop, { once: true })
        const write = (event: Json) => { try { controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`)) } catch { live.abort() } }
        const heartbeat = setInterval(() => { try { controller.enqueue(encoder.encode(": heartbeat\n\n")) } catch { live.abort() } }, HEARTBEAT_MS)
        live.signal.addEventListener("abort", () => clearInterval(heartbeat), { once: true })
        try {
          // Subscribed before the history is read, so nothing that happens in between is missed.
          const feed = await api("/api/event", { signal: live.signal, headers: { accept: "text/event-stream" } })
          const log = logOf(id)
          await refresh(id)
          if ((await active())[id] && !log.events.some((e) => e.type === "status")) add(log, { key: `run:${Date.now()}`, at: Date.now(), event: { type: "status", status: "working" } })
          for (const event of log.events) if (event.seq > after) write(event)
          let timer: ReturnType<typeof setTimeout> | undefined
          const later = () => {
            if (timer) return
            timer = setTimeout(() => {
              timer = undefined
              refresh(id).then((added) => added.forEach(write), (error) => write({ type: "error", message: error instanceof Error ? error.message : String(error), seq: log.events.at(-1)?.seq ?? 0, at: Date.now() }))
            }, REFRESH_MS)
          }
          for await (const event of sse(feed, live.signal)) {
            const data = record(event.data)
            if (data.sessionID !== id) continue
            const type = text(event.type)
            const seq = () => log.events.at(-1)?.seq ?? 0
            if (type === "session.text.delta") write({ type: "assistant_delta", text: text(data.delta), seq: seq(), at: millis(event.created) || Date.now() })
            else if (type === "session.execution.started") add(log, { key: `run:${text(event.id)}`, at: Date.now(), event: { type: "status", status: "working" } }).forEach(write)
            else if (type === "permission.asked") {
              add(log, approval(data)).forEach(write)
              add(log, { key: `ask:${text(data.id)}`, at: Date.now(), event: { type: "status", status: "needs_you" } }).forEach(write)
            } else if (type === "permission.replied") add(log, { key: `answer:${text(data.requestID)}`, at: Date.now(), event: { type: "status", status: "working" } }).forEach(write)
            if (REFRESHING.has(type)) later()
          }
        } catch (error) {
          if (!live.signal.aborted) write({ type: "error", message: error instanceof Error ? error.message : String(error), seq: 0, at: Date.now() })
        } finally {
          stop()
        }
      },
    })
    return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache", "x-accel-buffering": "no" } })
  }

  return async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const path = url.pathname.replace(/\/+$/, "") || "/"
    const method = request.method
    try {
      if (method === "GET" && path === "/v1/health") return json(200, { ok: true, app: "openrho", version: options.version ?? "unknown", harnesses: [HARNESS.id] })
      if (method === "GET" && path === "/v1/capabilities") return json(200, { app: "openrho", version: options.version ?? "unknown", harnesses: [HARNESS], sessions: "/v1/sessions" })
      if (path === "/v1/sessions") {
        if (method === "GET") {
          const harness = url.searchParams.get("harness")
          if (harness && harness !== HARNESS.id) return json(200, { sessions: [], harnesses: [HARNESS] })
          const [list, running] = await Promise.all([call("/api/session?parentID=null&archived=false&order=desc&limit=50"), active()])
          const sessions = (Array.isArray(list.data) ? list.data.map(record) : []).map((session) => summary(session, running))
          return json(200, { sessions, harnesses: [HARNESS] })
        }
        if (method === "POST") {
          const body = record(await request.json().catch(() => { throw Object.assign(new Error("invalid_json"), { status: 400 }) }))
          if (text(body.harness).trim() !== HARNESS.id) return json(400, { error: `unknown_harness: ${text(body.harness)}` })
          if (body.permissionMode !== undefined) return json(400, { error: `permission_mode_unsupported: ${HARNESS.id}` })
          const model = text(body.model)
          const slash = model.indexOf("/")
          const created = record((await post("/api/session", {
            ...(text(body.folder) ? { location: { directory: text(body.folder) } } : {}),
            ...(slash > 0 ? { model: { providerID: model.slice(0, slash), id: model.slice(slash + 1) } } : {}),
          })).data)
          const id = text(created.id)
          if (text(body.prompt)) await post(`/api/session/${id}/prompt`, { text: text(body.prompt) })
          return json(201, summary(created, await active()))
        }
        return json(405, { error: "method_not_allowed" })
      }
      const match = /^\/v1\/sessions\/([^/]+)(?:\/(events|send|approve|stop-turn|end))?$/.exec(path)
      if (!match) return json(404, { error: "not_found" })
      const id = nativeId(decodeURIComponent(match[1]))
      if (!id) return json(404, { error: "session_not_found" })
      const action = match[2]
      if (method === "GET" && action === "events") {
        await call(`/api/session/${id}`)
        const after = Number.parseInt(url.searchParams.get("after") ?? "0", 10)
        return events(id, Number.isFinite(after) ? after : 0, request.signal)
      }
      if (method === "GET" && !action) return json(200, summary(record((await call(`/api/session/${id}`)).data), await active()))
      if (method !== "POST") return json(405, { error: "method_not_allowed" })
      if (action === "end") return json(409, { error: "end_unsupported: OpenRho keeps every chat" })
      if (action === "stop-turn") return json(200, { stopped: (await post(`/api/session/${id}/interrupt`, {})).interrupted === true })
      const body = record(await request.json().catch(() => ({})))
      if (action === "send") {
        if (!text(body.text).trim()) return json(400, { error: "empty_message" })
        await post(`/api/session/${id}/prompt`, { text: text(body.text), delivery: body.mode === "after" ? "queue" : "steer" })
        return json(200, { accepted: true })
      }
      if (action === "approve") {
        const decision = { allow: "once", allow_always: "always", deny: "reject" }[text(body.decision)]
        if (!decision || !text(body.requestId).startsWith("per")) return json(400, { error: "invalid_decision" })
        await post(`/api/session/${id}/permission/${encodeURIComponent(text(body.requestId))}/reply`, { decision })
        return json(200, { ok: true })
      }
      return json(404, { error: "not_found" })
    } catch (error) {
      const status = (error as { status?: number }).status
      return json(typeof status === "number" && status >= 400 && status < 600 ? status : 500, { error: error instanceof Error ? error.message : String(error) })
    }
  }
}
