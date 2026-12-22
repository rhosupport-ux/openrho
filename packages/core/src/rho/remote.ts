/**
 * Remote control: while OpenRho runs and the person is signed in to RHOBEAR, this computer is one of their computers
 * and keeps one outbound relay socket open, so the phone app can list its chats and drive them. It registers the
 * computer once (machine.ts), dials the relay with the computer's own token (relay.ts) and answers the phone with
 * the session protocol from this server's API on loopback (remote-sessions.ts). Nothing listens on a port.
 *
 * The switch lives in the Rho home (`remote.json`, on unless turned off) and is read on every tick, so turning it off,
 * signing out, or the account removing the computer closes the socket within a moment. Every OpenRho server on the
 * computer runs this; a lock lets one of them hold the connection at a time.
 */
import type { Fetch } from "./device"
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { lstat, mkdir, realpath } from "node:fs/promises"
import { homedir, hostname } from "node:os"
import { dirname, join, sep } from "node:path"
import { Flock } from "@opencode/util/flock"
import type { CredentialVault } from "./credential-vault"
import { forgetMachineLocally, readMachine, readProvisionedMachine, registerMachine, type MachineInfo } from "./machine"
import { startRelay, type Relay, type RelayOptions } from "./relay"
import { directoryAllowed, remoteRouteAllowed, uploadAllowed } from "./remote-routes"
import { sessionsHandler } from "./remote-sessions"
import { readCloudCredential, readCloudSession } from "./session"

export type RemoteSetting = { enabled: boolean; removed?: boolean }
const settingFile = (home: string) => join(home, "remote.json")

/** Remote control is on unless the person turned it off (or the account removed this computer). */
export function readRemoteSetting(home: string): RemoteSetting {
  try {
    const value = JSON.parse(readFileSync(settingFile(home), "utf8")) as Partial<RemoteSetting>
    return { enabled: value.enabled !== false, ...(value.removed === true ? { removed: true } : {}) }
  } catch { return { enabled: true } }
}

export function writeRemoteSetting(home: string, setting: RemoteSetting) {
  mkdirSync(home, { recursive: true })
  const temporary = `${settingFile(home)}.${process.pid}.tmp`
  writeFileSync(temporary, `${JSON.stringify({ enabled: setting.enabled, ...(setting.removed ? { removed: true } : {}) }, null, 2)}\n`, { mode: 0o600 })
  renameSync(temporary, settingFile(home))
}

/** What this computer tells the account about itself. */
export function machineInfo(): MachineInfo {
  const os = ({ darwin: "macos", win32: "windows", linux: "linux" } as Record<string, string>)[process.platform] ?? process.platform
  return { name: hostname().replace(/\.local$/, "") || "Computer", os, harnesses: ["openrho"] }
}

export interface RemoteControlOptions {
  home: string
  vault: CredentialVault
  /** This server's own address, which relayed requests are answered from. */
  target: string
  /** This server's password, sent only to `target`. */
  password?: string
  version: string
  send?: Fetch
  info?: () => MachineInfo
  connect?: RelayOptions["connect"]
  reconnect?: RelayOptions["reconnect"]
  pollMs?: number
  log?: (message: string) => void
}

export interface RemoteControl {
  stop(): Promise<void>
  /** Whether this server holds the computer's relay connection (one server on the computer does). */
  holding(): boolean
}

export function startRemoteControl(options: RemoteControlOptions): RemoteControl {
  const send = options.send ?? fetch
  const info = options.info ?? machineInfo
  const log = options.log ?? (() => {})
  const pollMs = options.pollMs ?? 2_000
  const target = options.target.replace(/\/+$/, "")
  const credential = options.password ? `Basic ${Buffer.from(`opencode:${options.password}`).toString("base64")}` : undefined
  const api = (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    if (credential) headers.set("authorization", credential)
    return send(`${target}${path}`, { ...init, headers, redirect: "error" })
  }
  const handle = remoteHandler(api, sessionsHandler(api, { version: options.version }))

  // `sessionToken` is absent for a server the cloud registered itself (readProvisionedMachine): it has no session.
  type Running = { sessionId: string; url: string; machineId: string; sessionToken?: string; relay: Relay; lease: Flock.Lease; checking?: boolean }
  let running: Running | undefined
  let stopped = false
  let busy = false
  let waitUntil = 0
  let failures = 0

  async function close() {
    const current = running
    running = undefined
    if (!current) return
    current.relay.stop()
    await current.lease.release().catch(() => {})
  }

  /** The socket closed before it opened: if the account no longer has this computer, forget it and stay off. */
  async function refused(current: Running) {
    // A provisioned server cannot ask the account; the relay keeps retrying, and the cloud removes it with the server.
    if (current.checking || running !== current || !current.sessionToken) return
    current.checking = true
    try {
      const response = await send(`${current.url}/v1/machines/${encodeURIComponent(current.machineId)}`, {
        headers: { authorization: `Bearer ${current.sessionToken}` }, redirect: "error", signal: AbortSignal.timeout(15_000),
      })
      if (response.status !== 404 || running !== current) return
      log("This computer was removed from the RHOBEAR account; remote control is off")
      await close()
      await forgetMachineLocally({ sessionId: current.sessionId, url: current.url }, options.vault, options.home)
      writeRemoteSetting(options.home, { enabled: false, removed: true })
    } catch { /* no answer: the relay keeps retrying */ } finally { current.checking = false }
  }

  async function tick() {
    const setting = readRemoteSetting(options.home)
    // A server the cloud set up is already one of the account's computers: it dials as that one, signed in or not.
    const provisioned = setting.enabled ? readProvisionedMachine(options.home) : null
    const session = provisioned ? null : readCloudSession(options.home)
    if (!setting.enabled || (!provisioned && !session)) return close()
    const key = provisioned ? `provisioned:${provisioned.id}` : session!.sessionId
    if (running) {
      let same = running.sessionId === key
      if (same && session) try { same = readMachine(session, options.home)?.id === running.machineId } catch { same = false }
      if (same && provisioned) same = running.machineId === provisioned.id
      if (same) return
      await close()
    }
    if (Date.now() < waitUntil) return
    let lease: Flock.Lease
    // Another OpenRho server on this computer holding the connection is the usual answer here.
    try { lease = await Flock.acquire("rho-remote", { dir: join(options.home, ".locks"), timeoutMs: 1, baseDelayMs: 1, maxDelayMs: 1 }) }
    catch { return }
    try {
      let current: Running, token: string
      if (provisioned) {
        token = provisioned.token
        current = { sessionId: key, url: provisioned.url, machineId: provisioned.id, lease, relay: undefined as unknown as Relay }
      } else {
        const signedIn = await readCloudCredential(options.vault, options.home)
        if (!signedIn || signedIn.sessionId !== session!.sessionId) throw new Error("The RHOBEAR session is not in secure storage")
        const machine = await registerMachine(signedIn, options.vault, options.home, info(), send)
        if (machine.unconfirmed) log(`An earlier registration may have left an extra entry named "${machine.unconfirmed}" in your computers`)
        current = { sessionId: key, url: signedIn.url, machineId: machine.id, sessionToken: signedIn.token, lease, relay: undefined as unknown as Relay }
        token = machine.token
      }
      if (stopped || !readRemoteSetting(options.home).enabled) { await lease.release(); return }
      const { os, harnesses } = info()
      current.relay = startRelay({
        url: current.url,
        token,
        handle,
        allow: remoteRouteAllowed,
        hello: () => ({ type: "machine", os, harnesses, version: options.version }),
        connect: options.connect,
        reconnect: options.reconnect,
        onState: (state) => log(state === "online" ? "Reachable from your phone" : "Not reachable from your phone right now"),
        onRefused: () => { void refused(current) },
      })
      running = current
      failures = 0
    } catch (error) {
      await lease.release().catch(() => {})
      failures++
      waitUntil = Date.now() + Math.min(60_000, 1_000 * 2 ** Math.min(failures, 6))
      log(`Remote control could not start: ${error instanceof Error ? error.message : String(error)}`)
    }
  }

  const timer = setInterval(() => {
    if (busy || stopped) return
    busy = true
    void tick().finally(() => { busy = false })
  }, pollMs)
  timer.unref?.()
  busy = true
  void tick().finally(() => { busy = false })

  return {
    holding: () => running !== undefined,
    async stop() {
      stopped = true
      clearInterval(timer)
      while (busy) await new Promise((resolve) => setTimeout(resolve, 10))
      await close()
    },
  }
}

const CACHE_MS = 5_000
const SESSION_ID = /^ses_[A-Za-z0-9]{1,64}$/
const SESSION_MENTION = /ses_[A-Za-z0-9]{1,64}/g
const MEDIA_MENTION = /(?:media:|\/api\/experimental\/media\/)([0-9a-f]{64})/g
/** Lists that can name chats in any folder; their answers leave out the unreachable ones. */
const LISTS = new Set(["/api/session", "/api/session/active", "/api/permission/request", "/api/form"])

/** Request headers a relayed native call keeps (what the server reads, if the cloud forwards it); `api` adds the password. */
const PASSED = ["content-type", "accept", "accept-language", "last-event-id", "if-none-match", "x-request-id", "range", "if-modified-since", "x-opencode-capabilities"]

/**
 * Serves a relayed request the gate (remote-routes) let through: the session protocol under /v1, and the listed
 * native OpenRho routes passed to this server on loopback. Every folder a request names must be inside one of this
 * computer's projects or the uploads folder (directoryAllowed), file routes and new chats must name one, and a relayed
 * upload must land in the uploads folder.
 */
export function remoteHandler(
  api: (path: string, init?: RequestInit) => Promise<Response>,
  sessions: (request: Request) => Promise<Response>,
  options: { home?: string } = {},
) {
  let tmp: Promise<string> | undefined
  const temporary = () => (tmp ??= api("/api/info").then(async (response) => {
    const info = response.ok ? ((await response.json()) as { paths?: { tmp?: unknown } }) : undefined
    return typeof info?.paths?.tmp === "string" ? info.paths.tmp : ""
  }).catch(() => "").then((value) => { if (!value) tmp = undefined; return value }))
  const refused = () => Response.json({ error: "machine_scope" }, { status: 403 })
  const real = (dir: string) => realpath(dir).catch(() => undefined)

  // The projects (roots and worktrees, real paths) change only when someone opens a folder on the computer.
  let known: { at: number; roots: Promise<string[]> } | undefined
  const roots = () => {
    if (known && Date.now() - known.at < CACHE_MS) return known.roots
    const listed = api("/api/project").then((response) => (response.ok ? (response.json() as Promise<unknown>) : []), () => [])
    const value = listed.then((list) => Promise.all((Array.isArray(list) ? (list as Array<{ canonical?: unknown; sandboxes?: unknown }>) : [])
      .flatMap((project) => [project.canonical, ...(Array.isArray(project.sandboxes) ? project.sandboxes : [])])
      .filter((root): root is string => typeof root === "string")
      .map(async (root) => (await real(root)) ?? "")))
    known = { at: Date.now(), roots: value }
    return value
  }

  /** The folder is a real directory inside a project root, a worktree, or the uploads folder (symlinks resolved). */
  async function folderAllowed(dir: unknown) {
    if (typeof dir !== "string" || !dir) return false
    const target = await real(dir)
    if (!target) return false
    const base = await temporary()
    const uploads = base ? ((await real(join(base, "uploads"))) ?? join(base, "uploads")) : undefined
    return directoryAllowed(target, await roots(), { home: (await real(options.home ?? homedir())) ?? options.home ?? homedir(), uploads })
  }

  // A chat is reachable only when its stored folder is; answers are kept briefly so a list costs one lookup per chat.
  const chats = new Map<string, { at: number; allowed: Promise<boolean> }>()
  const remember = (id: string, allowed: Promise<boolean>) => {
    if (chats.size > 1000) chats.clear()
    chats.set(id, { at: Date.now(), allowed })
    return allowed
  }
  function chatAllowed(id: string) {
    if (!SESSION_ID.test(id)) return Promise.resolve(false)
    const cached = chats.get(id)
    if (cached && Date.now() - cached.at < CACHE_MS) return cached.allowed
    return remember(id, api(`/api/session/${id}`).then(async (response) => {
      if (!response.ok) return false
      const read = (await response.json()) as { data?: { location?: { directory?: unknown } }; location?: { directory?: unknown } }
      return folderAllowed((read.data ?? read).location?.directory)
    }, () => false))
  }
  // Media blobs are keyed by the sha256 of their bytes, not by chat, so a blob is served (or attached to a prompt)
  // only once a reachable chat's answer has shown its hash to the phone.
  const shown = new Set<string>()
  const note = (text: string) => {
    for (const match of text.matchAll(MEDIA_MENTION)) {
      if (shown.size > 10_000) shown.clear()
      shown.add(match[1])
    }
  }
  const mediaShown = (text: string) => [...text.matchAll(MEDIA_MENTION)].every((match) => shown.has(match[1]))
  /** A reachable chat's answer, read once so the media it shows can be served afterwards. */
  async function noted(response: Response) {
    if (!response.ok || !(response.headers.get("content-type") ?? "").includes("json")) return response
    const text = await response.text()
    note(text)
    return new Response(text, { status: response.status, headers: response.headers })
  }

  /** Every chat id a value mentions is reachable. */
  const mentionsAllowed = async (text: string) => {
    const ids = new Set([...text.matchAll(SESSION_MENTION)].map((match) => match[0]))
    return (await Promise.all([...ids].map(chatAllowed))).every(Boolean)
  }
  /** Seeds the chat answers from a list that carries each chat's folder, then keeps the reachable entries. */
  async function keep(items: unknown[]) {
    for (const item of items as Array<{ id?: unknown; folder?: unknown; location?: { directory?: unknown } }>) {
      const id = typeof item?.id === "string" ? item.id.replace(/^openrho:/, "") : undefined
      const folder = item?.location?.directory ?? item?.folder
      if (id && SESSION_ID.test(id) && typeof folder === "string" && !chats.has(id)) remember(id, folderAllowed(folder))
    }
    const verdicts = await Promise.all(items.map((item) => mentionsAllowed(JSON.stringify(item))))
    return items.filter((_, index) => verdicts[index])
  }
  /** A list answer with the unreachable chats left out (arrays under data or sessions, or a map keyed by chat id). */
  async function pruned(response: Response) {
    if (!response.ok) return response
    const body = (await response.json()) as unknown
    const prune = async (value: unknown): Promise<unknown> => {
      if (Array.isArray(value)) return keep(value)
      if (!value || typeof value !== "object") return value
      const entries = await Promise.all(Object.entries(value).map(async ([key, inner]) => {
        if (SESSION_ID.test(key)) return (await chatAllowed(key)) ? [key, inner] : undefined
        return [key, key === "data" || key === "sessions" ? await prune(inner) : inner]
      }))
      return Object.fromEntries(entries.filter((entry): entry is [string, unknown] => entry !== undefined))
    }
    return Response.json(await prune(body), { status: response.status, headers: { "content-type": "application/json" } })
  }
  /** The live event stream without any event that mentions an unreachable chat. */
  function filtered(response: Response) {
    if (!response.ok || !response.body) return response
    const decoder = new TextDecoder()
    const encoder = new TextEncoder()
    let buffer = ""
    const body = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      async transform(chunk, controller) {
        buffer += decoder.decode(chunk, { stream: true })
        for (let at = buffer.indexOf("\n\n"); at >= 0; at = buffer.indexOf("\n\n")) {
          const block = buffer.slice(0, at + 2)
          buffer = buffer.slice(at + 2)
          if (await mentionsAllowed(block)) {
            note(block)
            controller.enqueue(encoder.encode(block))
          }
        }
      },
      async flush(controller) {
        if (buffer && (await mentionsAllowed(buffer))) {
          note(buffer)
          controller.enqueue(encoder.encode(buffer))
        }
      },
    }))
    return new Response(body, { status: response.status, headers: response.headers })
  }

  /** A relayed upload's existing folders resolve inside the real uploads folder, and it never writes through a symlink. */
  async function uploadTargetAllowed(target: string, base: string) {
    const uploads = join(base, "uploads")
    await mkdir(uploads, { recursive: true, mode: 0o700 }).catch(() => undefined)
    const folder = await lstat(uploads).catch(() => undefined)
    if (!folder?.isDirectory() || folder.isSymbolicLink() || (process.getuid && folder.uid !== process.getuid())) return false
    const root = await real(uploads)
    if (!root) return false
    let parent = dirname(target)
    for (;;) {
      const resolved = await real(parent)
      if (resolved) {
        if (resolved !== root && !resolved.startsWith(`${root}${sep}`)) return false
        break
      }
      const up = dirname(parent)
      if (up === parent) return false
      parent = up
    }
    const existing = await lstat(target).catch(() => undefined)
    return !existing || (existing.isFile() && !existing.isSymbolicLink())
  }

  const json = (body: ArrayBuffer | undefined) => {
    try { return body?.byteLength ? (JSON.parse(new TextDecoder().decode(body)) as Record<string, unknown>) : {} } catch { return undefined }
  }

  return async (request: Request) => {
    const url = new URL(request.url)
    const body = request.method === "GET" || request.method === "HEAD" ? undefined : await request.arrayBuffer()
    if (url.pathname.startsWith("/v1/")) {
      // A new chat names its folder, and it must be one of this computer's projects; an existing chat must be in one.
      if (request.method === "POST" && url.pathname === "/v1/sessions" && !(await folderAllowed(json(body)?.folder))) return refused()
      const chat = /^\/v1\/sessions\/([^/]+)/.exec(url.pathname)?.[1]
      if (chat !== undefined && !(await chatAllowed(safeDecode(chat).replace(/^openrho:/, "")))) return refused()
      const answer = await sessions(new Request(request.url, { method: request.method, headers: request.headers, body, signal: request.signal }))
      return request.method === "GET" && url.pathname === "/v1/sessions" ? pruned(answer) : answer
    }
    if (!remoteRouteAllowed(request.method, url.pathname)) return refused()

    const keys = [...url.searchParams.keys()].filter((key) => key === "location" || key.startsWith("location["))
    const folders = url.searchParams.getAll("location[directory]")
    if (keys.some((key) => key !== "location[directory]") || folders.length > 1) return refused()
    const files = url.pathname.startsWith("/api/fs/") || url.pathname === "/api/experimental/fs/write"
    if (files && folders.length === 0) return refused()
    if (folders.length === 1 && !(await folderAllowed(folders[0]))) return refused()
    const directories = url.searchParams.getAll("directory")
    if (directories.length > 1 || (directories.length === 1 && !(await folderAllowed(directories[0])))) return refused()
    // A route about one chat answers only for a chat whose folder is reachable.
    const chat = /^\/api\/(?:experimental\/)?session\/([^/]+)/.exec(url.pathname)?.[1]
    if (chat !== undefined && chat !== "active" && !(await chatAllowed(chat))) return refused()
    const media = /^\/api\/experimental\/media\/([^/]+)$/.exec(url.pathname)?.[1]
    if (media !== undefined && !shown.has(media)) return refused()
    if (chat !== undefined && body?.byteLength && !mediaShown(new TextDecoder().decode(body))) return refused()

    // Creating or moving a chat names its folder in the body.
    const creates = request.method === "POST" && url.pathname === "/api/session"
    if (creates || (request.method === "POST" && /^\/api\/session\/[^/]+\/move$/.test(url.pathname))) {
      const location = json(body)?.location as { directory?: unknown } | undefined
      if (location === undefined ? creates : !(await folderAllowed(location?.directory))) return refused()
    }
    if (url.pathname === "/api/experimental/fs/write") {
      const paths = url.searchParams.getAll("path")
      const base = await temporary()
      if (paths.length !== 1 || !uploadAllowed(paths[0], base) || !(await uploadTargetAllowed(paths[0], base))) return refused()
    }

    const headers = new Headers()
    for (const name of PASSED) {
      const value = request.headers.get(name)
      if (value !== null) headers.set(name, value)
    }
    const answer = await api(`${url.pathname}${url.search}`, { method: request.method, headers, body, signal: request.signal })
    if (request.method !== "GET") return answer
    if (url.pathname === "/api/event") return filtered(answer)
    if (LISTS.has(url.pathname)) return pruned(answer)
    return chat !== undefined && chat !== "active" ? noted(answer) : answer
  }
}

const safeDecode = (value: string) => { try { return decodeURIComponent(value) } catch { return "" } }
