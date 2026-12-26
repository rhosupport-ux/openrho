/**
 * The relay client for this computer: an outbound WebSocket to the RHOBEAR cloud relay (`GET /v1/relay/connect` with
 * `Bearer rho_mch_…`), kept alive, through which the phone's requests for this computer arrive. Nothing listens on a
 * port. Ported from rhobear-builds `bridge/src/relay-client.mjs` with the same frames, so the cloud treats OpenRho
 * like any other connector; each request is served by `handle` in this process instead of a loopback hop.
 *
 * Protocol (all JSON text frames):
 *   From relay:  {type:'request', id, method, path, headers, body}
 *                {type:'cancel', id}
 *                {type:'ping'}
 *   To relay:    {type:'response', id, status, headers}
 *                {type:'body', id, chunk (base64), final}
 *                {type:'error', id, message}
 *                {type:'pong'}
 *                {type:'machine', os, harnesses, version, goodbye:true}   (once, on open)
 *                {type:'goodbye', reason}   (last, before this computer closes the socket on purpose)
 */

type Frame = { type?: unknown; id?: unknown; method?: unknown; path?: unknown; headers?: unknown; body?: unknown }
type Socket = Pick<WebSocket, "send" | "close" | "readyState" | "bufferedAmount" | "addEventListener">

export interface RelayOptions {
  /** The cloud base, e.g. https://api.rhobear.ai. */
  url: string
  /** This computer's connector token. */
  token: string
  /** Serves one relayed request (path relative to the computer, e.g. /v1/sessions). */
  handle: (request: Request) => Promise<Response>
  /** The gate, given the raw method and path (before URL parsing tidies dot segments); a refusal is 403 machine_scope. */
  allow?: (method: string, pathname: string) => boolean
  /** The frame sent on every open saying what this computer is. */
  hello?: () => Record<string, unknown> | undefined
  /** Opens the socket; defaults to the runtime's WebSocket with the Authorization header. */
  connect?: (url: string, headers: Record<string, string>) => Socket
  onState?: (state: "online" | "offline") => void
  /** The cloud closed a socket that never opened (a refused token, or no network): the caller can check why. */
  onRefused?: () => void
  reconnect?: { baseMs: number; maxMs: number }
}

/**
 * What the phone says while this computer cannot be reached: OpenRho was closed on it, or phone access was turned off.
 * Without a goodbye (shutdown, sleep, no internet, a restart for an update) the relay reads the silence as "off or no
 * internet", which `goodbye: true` in the hello frame lets it do.
 */
export type Goodbye = "closed" | "switched_off"

export interface Relay {
  /** Settles once the goodbye is out, or after half a second. */
  stop(goodbye?: Goodbye): Promise<void>
  online(): boolean
}

/** Pause a response above this outbound buffer (bytes); resume below half. */
const HIGH_WATER = 4 * 1024 * 1024
const DRAIN_POLL_MS = 50
/** The cloud refuses a body frame above 256 KiB (relay.mjs MAX_STREAM_CHUNK_BYTES); stay well under it. */
const MAX_CHUNK = 64 * 1024
const SKIPPED = new Set(["transfer-encoding", "connection", "keep-alive", "content-encoding", "content-length"])

const defaultConnect = (url: string, headers: Record<string, string>): Socket =>
  // Bun's WebSocket takes handshake headers; the server runtime passes its own constructor for others.
  new (WebSocket as unknown as new (url: string, options: { headers: Record<string, string> }) => WebSocket)(url, { headers })

export function startRelay(options: RelayOptions): Relay {
  const base = options.reconnect?.baseMs ?? 1_000
  const max = options.reconnect?.maxMs ?? 60_000
  const connect = options.connect ?? defaultConnect
  const wsUrl = `${options.url.replace(/\/+$/, "")}/v1/relay/connect`.replace(/^http/, "ws")
  const active = new Map<string, AbortController>()
  let socket: Socket | undefined
  let opened = false
  let closed = false
  let retries = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let online = false

  const setOnline = (value: boolean) => {
    if (online === value) return
    online = value
    options.onState?.(value ? "online" : "offline")
  }

  const send = (ws: Socket, frame: Record<string, unknown>) => {
    try { ws.send(JSON.stringify(frame)); return true } catch { return false }
  }

  /** Wait while the shared outbound buffer is above the high-water mark, so a fast stream never buffers unbounded. */
  const drained = async (ws: Socket, signal: AbortSignal) => {
    while (ws.bufferedAmount > HIGH_WATER / 2 && !signal.aborted && ws.readyState === 1) {
      await new Promise((resolve) => setTimeout(resolve, DRAIN_POLL_MS))
    }
  }

  async function serve(ws: Socket, frame: Frame) {
    const id = String(frame.id)
    const abort = new AbortController()
    active.get(id)?.abort()
    active.set(id, abort)
    try {
      const headers = new Headers()
      if (frame.headers && typeof frame.headers === "object") {
        for (const [key, value] of Object.entries(frame.headers as Record<string, unknown>)) {
          // The cloud allow-list never forwards an Authorization; drop any that arrives anyway.
          if (key.toLowerCase() === "authorization" || typeof value !== "string") continue
          headers.set(key, value)
        }
      }
      const method = typeof frame.method === "string" ? frame.method.toUpperCase() : "GET"
      const path = typeof frame.path === "string" && frame.path.startsWith("/") ? frame.path : "/"
      if (options.allow && !options.allow(method, path.split("?", 1)[0])) {
        if (send(ws, { type: "response", id, status: 403, headers: { "content-type": "application/json" } })) {
          send(ws, { type: "body", id, chunk: Buffer.from(JSON.stringify({ error: "machine_scope" })).toString("base64"), final: false })
          send(ws, { type: "body", id, chunk: "", final: true })
        }
        return
      }
      const body = typeof frame.body === "string" && frame.body && method !== "GET" && method !== "HEAD" ? new Blob([Buffer.from(frame.body, "base64")]) : undefined
      const response = await options.handle(new Request(new URL(path, "http://computer.relay").href, { method, headers, body, signal: abort.signal }))
      if (abort.signal.aborted) { await response.body?.cancel().catch(() => {}); return }
      const out: Record<string, string> = {}
      response.headers.forEach((value, key) => { if (!SKIPPED.has(key.toLowerCase())) out[key] = value })
      if (!send(ws, { type: "response", id, status: response.status, headers: out })) return
      const reader = response.body?.getReader()
      if (reader) {
        abort.signal.addEventListener("abort", () => { reader.cancel().catch(() => {}) }, { once: true })
        for (;;) {
          const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }))
          if (done || !value || abort.signal.aborted) break
          for (let at = 0; at < value.byteLength; at += MAX_CHUNK) {
            const chunk = Buffer.from(value.buffer, value.byteOffset + at, Math.min(MAX_CHUNK, value.byteLength - at))
            if (!send(ws, { type: "body", id, chunk: chunk.toString("base64"), final: false })) { abort.abort(); break }
          }
          await drained(ws, abort.signal)
        }
      }
      if (!abort.signal.aborted) send(ws, { type: "body", id, chunk: "", final: true })
    } catch (error) {
      if (!abort.signal.aborted) send(ws, { type: "error", id, message: error instanceof Error ? error.message : String(error) })
    } finally {
      if (active.get(id) === abort) active.delete(id)
    }
  }

  function open() {
    if (closed) return
    opened = false
    const ws = connect(wsUrl, { authorization: `Bearer ${options.token}` })
    socket = ws
    ws.addEventListener("open", () => {
      if (socket !== ws) return
      opened = true
      retries = 0
      setOnline(true)
      const hello = options.hello?.()
      if (hello) send(ws, hello)
    })
    ws.addEventListener("message", (event) => {
      let frame: Frame
      try { frame = JSON.parse(String((event as MessageEvent).data)) as Frame } catch { return }
      if (frame.type === "ping") { send(ws, { type: "pong" }); return }
      if (frame.type === "cancel") { active.get(String(frame.id))?.abort(); active.delete(String(frame.id)); return }
      if (frame.type === "request" && typeof frame.id === "string") void serve(ws, frame)
    })
    ws.addEventListener("close", () => {
      if (socket !== ws) return
      socket = undefined
      for (const abort of active.values()) abort.abort()
      active.clear()
      setOnline(false)
      if (!opened && !closed) options.onRefused?.()
      schedule()
    })
    // An error is always followed by close, which reconnects.
    ws.addEventListener("error", () => {})
  }

  /** Capped exponential backoff with jitter, like the bridge client. */
  function schedule() {
    if (closed || timer) return
    retries++
    const delay = Math.min(max, base * 2 ** Math.min(retries - 1, 8))
    timer = setTimeout(() => { timer = undefined; open() }, delay + delay * Math.random() * 0.25)
  }

  open()
  return {
    async stop(goodbye) {
      closed = true
      if (timer) { clearTimeout(timer); timer = undefined }
      for (const abort of active.values()) abort.abort()
      active.clear()
      const ws = socket
      socket = undefined
      setOnline(false)
      if (!ws) return
      const gone = new Promise<void>((resolve) => ws.addEventListener("close", () => resolve()))
      const said = goodbye !== undefined && ws.readyState === 1 && send(ws, { type: "goodbye", reason: goodbye })
      try { ws.close(1000, "remote control off") } catch { return }
      if (said) await Promise.race([gone, new Promise((resolve) => setTimeout(resolve, 500))])
    },
    online: () => online && socket?.readyState === 1,
  }
}
