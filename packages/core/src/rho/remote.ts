/**
 * Remote control: while OpenRho runs and the person is signed in to RHOBEAR, this computer is one of their computers
 * and keeps one outbound relay socket open, so the phone app can list its chats and drive them. It registers the
 * computer once (machine.ts), dials the relay with the computer's own token (relay.ts) and answers the phone with
 * the session protocol from this server's API on loopback (remote-sessions.ts). Nothing listens on a port.
 *
 * The switch lives in the Rho home (`remote.json`) and is read on every tick, so turning it off, signing out, or the
 * account removing the computer closes the socket within a moment. With the switch off the person can still let single
 * chats in (`/remote-control`): the socket is then open for those chats and nothing else. Every OpenRho server on the
 * computer runs this; a lock lets one of them hold the connection at a time.
 */
import type { Fetch } from "./device"
import { lstat, mkdir, realpath } from "node:fs/promises"
import { homedir, hostname } from "node:os"
import { basename, dirname, join, relative, resolve, sep } from "node:path"
import { fileURLToPath } from "node:url"
import { Flock } from "@openrho/util/flock"
import { RhoChat } from "./chat"
import { FOLDER } from "./chat-folder"
import type { CredentialVault } from "./credential-vault"
import { forgetMachineLocally, readMachine, readProvisionedMachine, registerMachine, type MachineInfo } from "./machine"
import { startRelay, type Goodbye, type Relay, type RelayOptions } from "./relay"
import { phoneTouched, withoutMark } from "./asked"
import { ASK_HEADER, asked, askFrom, doorOf, FROM_AWAY_HEADER, PROVIDERS, type Door } from "./key-door"
import {
  chatFolderAllowed,
  chatRouteAllowed,
  directoryAllowed,
  phoneRequired,
  remoteRouteAllowed,
  uploadAllowed,
} from "./remote-routes"
import { sessionsHandler } from "./remote-sessions"
import { chatsLetIn, readRemoteSetting, writeRemoteSetting } from "./remote-setting"
import { readCloudCredential, readCloudSession } from "./session"

export {
  chatsLetIn,
  letChatIn,
  noteOldWay,
  oldWayGone,
  readRemoteSetting,
  toldOldWay,
  writeRemoteSetting,
  type RemoteSetting,
} from "./remote-setting"

/** What a phone may reach on this computer now. `chats` is absent for all of it, and empty for nothing. */
function reach(home: string) {
  const setting = readRemoteSetting(home)
  // A server the cloud set up is already one of the account's computers: it dials as that one, signed in or not.
  // Nobody sits at it to be asked, so only an explicit "off" keeps it from dialling.
  const provisioned = setting.enabled || setting.ask === "first" ? readProvisionedMachine(home) : null
  if (provisioned) return { provisioned, session: null }
  const session = readCloudSession(home)
  if (setting.enabled && session) return { provisioned, session }
  return { provisioned, session, chats: chatsLetIn(setting, session?.sessionId) }
}

/** Whether something that was open before is not any more. */
const narrowed = (before: readonly string[] | undefined, now: readonly string[] | undefined) =>
  now !== undefined && (before === undefined || before.some((id) => !now.includes(id)))

/** What this computer tells the account about itself. */
export function machineInfo(): MachineInfo {
  const os =
    ({ darwin: "macos", win32: "windows", linux: "linux" } as Record<string, string>)[process.platform] ??
    process.platform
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
  stop(goodbye?: Goodbye): Promise<void>
  /** Whether this server holds the computer's relay connection (one server on the computer does). */
  holding(): boolean
}

export function startRemoteControl(options: RemoteControlOptions): RemoteControl {
  const send = options.send ?? fetch
  const info = options.info ?? machineInfo
  const log = options.log ?? (() => {})
  const pollMs = options.pollMs ?? 2_000
  const target = options.target.replace(/\/+$/, "")
  const credential = options.password
    ? `Basic ${Buffer.from(`opencode:${options.password}`).toString("base64")}`
    : undefined
  const api = (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    if (credential) headers.set("authorization", credential)
    return send(`${target}${path}`, { ...init, headers, redirect: "error" })
  }
  let looked: { at: number; chats: readonly string[] | undefined } | undefined
  const handle = remoteHandler(api, sessionsHandler(api, { version: options.version }), {
    door: doorOf(options.home),
    log,
    chats() {
      if (!looked || Date.now() - looked.at > LOOK_MS) looked = { at: Date.now(), chats: reach(options.home).chats }
      return looked.chats
    },
  })

  // `sessionToken` is absent for a server the cloud registered itself (readProvisionedMachine): it has no session.
  type Running = {
    sessionId: string
    url: string
    machineId: string
    sessionToken?: string
    relay: Relay
    lease: Flock.Lease
    /** The chats this connection was opened for; absent for the whole computer. */
    chats?: readonly string[]
    checking?: boolean
  }
  let running: Running | undefined
  let stopped = false
  let busy = false
  let waitUntil = 0
  let failures = 0

  async function close(goodbye?: Goodbye) {
    const current = running
    running = undefined
    if (!current) return
    await current.relay.stop(goodbye)
    await current.lease.release().catch(() => {})
  }

  /** The socket closed before it opened: if the account no longer has this computer, forget it and stay off. */
  async function refused(current: Running) {
    // A provisioned server cannot ask the account; the relay keeps retrying, and the cloud removes it with the server.
    if (current.checking || running !== current || !current.sessionToken) return
    current.checking = true
    try {
      const response = await send(`${current.url}/v1/machines/${encodeURIComponent(current.machineId)}`, {
        headers: { authorization: `Bearer ${current.sessionToken}` },
        redirect: "error",
        signal: AbortSignal.timeout(15_000),
      })
      if (response.status !== 404 || running !== current) return
      log("This computer was removed from the RHOBEAR account; remote control is off")
      // Off first: tick() runs while the rest is awaited, and with the setting still on it would register this computer again.
      // If this cannot be written nothing else changes, and the next refused connection tries again.
      await writeRemoteSetting(options.home, { enabled: false, removed: true })
      running = undefined
      void current.relay.stop()
      // The lease goes last: switched on again meanwhile, neither this process nor another may pick up the old record.
      try {
        await forgetMachineLocally({ sessionId: current.sessionId, url: current.url }, options.vault, options.home)
      } finally {
        await current.lease.release().catch(() => {})
      }
    } catch {
      /* no answer: the relay keeps retrying */
    } finally {
      current.checking = false
    }
  }

  async function tick() {
    const { provisioned, session, chats } = reach(options.home)
    if (chats?.length === 0) return close("switched_off")
    const key = provisioned ? `provisioned:${provisioned.id}` : session!.sessionId
    if (running) {
      let same = running.sessionId === key
      if (same && session)
        try {
          same = readMachine(session, options.home)?.id === running.machineId
        } catch {
          same = false
        }
      if (same && provisioned) same = running.machineId === provisioned.id
      // A chat that ended takes its open streams with it; the others dial again at once.
      if (same && !narrowed(running.chats, chats)) {
        running.chats = chats
        return
      }
      await close()
    }
    if (Date.now() < waitUntil) return
    let lease: Flock.Lease
    // Another OpenRho server on this computer holding the connection is the usual answer here.
    try {
      lease = await Flock.acquire("rho-remote", {
        dir: join(options.home, ".locks"),
        timeoutMs: 1,
        baseDelayMs: 1,
        maxDelayMs: 1,
      })
    } catch {
      return
    }
    try {
      let current: Running, token: string
      if (provisioned) {
        token = provisioned.token
        current = {
          sessionId: key,
          url: provisioned.url,
          machineId: provisioned.id,
          lease,
          relay: undefined as unknown as Relay,
        }
      } else {
        const signedIn = await readCloudCredential(options.vault, options.home)
        if (!signedIn || signedIn.sessionId !== session!.sessionId)
          throw new Error("The RHOBEAR session is not in secure storage")
        const machine = await registerMachine(signedIn, options.vault, options.home, info(), send)
        if (machine.unconfirmed)
          log(`An earlier registration may have left an extra entry named "${machine.unconfirmed}" in your computers`)
        current = {
          sessionId: key,
          url: signedIn.url,
          machineId: machine.id,
          sessionToken: signedIn.token,
          lease,
          relay: undefined as unknown as Relay,
        }
        token = machine.token
      }
      const now = reach(options.home)
      if (stopped || now.chats?.length === 0) {
        await lease.release()
        return
      }
      current.chats = now.chats
      const { os, harnesses } = info()
      current.relay = startRelay({
        url: current.url,
        token,
        handle,
        allow: remoteRouteAllowed,
        hello: () => ({ type: "machine", os, harnesses, version: options.version, goodbye: true }),
        connect: options.connect,
        reconnect: options.reconnect,
        onState: (state) =>
          log(state === "online" ? "Reachable from your phone" : "Not reachable from your phone right now"),
        onRefused: () => {
          void refused(current)
        },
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
    void tick().finally(() => {
      busy = false
    })
  }, pollMs)
  timer.unref?.()
  busy = true
  void tick().finally(() => {
    busy = false
  })

  return {
    holding: () => running !== undefined,
    async stop(goodbye) {
      stopped = true
      clearInterval(timer)
      while (busy) await new Promise((resolve) => setTimeout(resolve, 10))
      await close(goodbye)
    },
  }
}

const CACHE_MS = 5_000
/** How long an answer to "what may the phone reach" holds, so a stream of small events does not read the disk for each. */
const LOOK_MS = 250
const SESSION_ID = /^ses_[A-Za-z0-9]{1,64}$/
/** A chat's own folder name: the day it started and eight letters or digits (app chat-side-model.ts `chatName`). */
const CHAT_FOLDER_NAME = /^\d{4}-\d{2}-\d{2}-[A-Za-z0-9]{8}$/
const SESSION_MENTION = /ses_[A-Za-z0-9]{1,64}/g
const MEDIA_REF = /^media:([0-9a-f]{64})$/
/** An upload of its own folder below the uploads folder, in a message or a tool's words. */
const UPLOAD_MENTION = /[\\/]uploads[\\/]+([A-Za-z0-9_-]+)[\\/]/g
const MEDIA_MENTION = /(?:media:|\/api\/experimental\/media\/)([0-9a-f]{64})/g
/** Lists that can name chats in any folder; their answers leave out the unreachable ones. */
const LISTS = new Set([
  "/api/session",
  "/api/session/active",
  "/api/permission/request",
  "/api/form",
  "/api/vcs/pushed",
  "/api/question",
])

/** What answers for the folder this server started in when none is named. For one chat it answers for that chat's. */
const PLACED = new Set(["/api/location", "/api/agent", "/api/command", "/api/model", "/api/model/default"])

/** Request headers a relayed native call keeps (what the server reads, if the cloud forwards it); `api` adds the password. */
const PASSED = [
  "content-type",
  "accept",
  "accept-language",
  "last-event-id",
  "if-none-match",
  "x-request-id",
  "range",
  "if-modified-since",
  "x-opencode-capabilities",
]

/**
 * Serves a relayed request the gate (remote-routes) let through: the session protocol under /v1, and the listed
 * native OpenRho routes passed to this server on loopback. Every folder a request names must be inside one of this
 * computer's projects, the uploads folder, or a chat of the Chat side; file routes and new chats must name one, and a
 * relayed upload must land in the uploads folder. A chat the engine knows may keep its own folder gone. While only
 * single chats are let in, all of that shrinks to those chats, their helpers and their folders.
 */
export function remoteHandler(
  api: (path: string, init?: RequestInit) => Promise<Response>,
  sessions: (request: Request) => Promise<Response>,
  options: {
    home?: string
    door?: Pick<Door, "unseal" | "phones" | "pushID">
    log?: (message: string) => void
    /** The chats let in one by one; undefined while the whole computer is reachable. */
    chats?: () => readonly string[] | undefined
  } = {},
) {
  const only = () => options.chats?.()
  let tmp: Promise<string> | undefined
  const temporary = () =>
    (tmp ??= api("/api/info")
      .then(async (response) => {
        const info = response.ok ? ((await response.json()) as { paths?: { tmp?: unknown } }) : undefined
        return typeof info?.paths?.tmp === "string" ? info.paths.tmp : ""
      })
      .catch(() => "")
      .then((value) => {
        if (!value) tmp = undefined
        return value
      }))
  const refused = () => Response.json({ error: "machine_scope" }, { status: 403 })
  const real = (dir: string) => realpath(dir).catch(() => undefined)

  // The projects (roots and worktrees, real paths) change only when someone opens a folder on the computer.
  let known: { at: number; roots: Promise<string[]>; read?: boolean } | undefined
  const roots = (anew = false) => {
    if (known && (anew ? !known.read : Date.now() - known.at < CACHE_MS)) return known.roots
    const listed = api("/api/project").then(
      (response) => (response.ok ? (response.json() as Promise<unknown>) : []),
      () => [],
    )
    const value = listed.then((list) =>
      Promise.all(
        (Array.isArray(list) ? (list as Array<{ canonical?: unknown; sandboxes?: unknown }>) : [])
          .flatMap((project) => [project.canonical, ...(Array.isArray(project.sandboxes) ? project.sandboxes : [])])
          .filter((root): root is string => typeof root === "string")
          .map(async (root) => (await real(root)) ?? ""),
      ),
    )
    const kept: NonNullable<typeof known> = { at: Date.now(), roots: value }
    known = kept
    const done = () => void (kept.read = true)
    void value.then(done, done)
    return value
  }
  /** A no is never kept: a chat may have come this moment, with a folder that was not known. */
  const inProject = async (target: string, places: Parameters<typeof directoryAllowed>[2]) =>
    directoryAllowed(target, await roots(), places) || directoryAllowed(target, await roots(true), places)

  // Where a chat works and which chat it helps. A chat can move, so this is kept only briefly.
  type Place = { folder?: string; parent?: string }
  const places = new Map<string, { at: number; place: Promise<Place> }>()
  const placeOf = (id: string) => {
    const cached = places.get(id)
    if (cached && Date.now() - cached.at < CACHE_MS) return cached.place
    if (places.size > 1000) places.clear()
    const place = api(`/api/session/${id}`)
      .then(async (response): Promise<Place> => {
        if (!response.ok) return {}
        const read = (await response.json()) as Entry
        const chat = (read.data ?? read) as Entry
        const folder = (chat.location as Entry | undefined)?.directory
        return {
          folder: typeof folder === "string" ? await real(folder) : undefined,
          parent: typeof chat.parentID === "string" ? chat.parentID : undefined,
        }
      })
      .catch((): Place => ({}))
    places.set(id, { at: Date.now(), place })
    return place
  }
  const chatFolders = async (ids: readonly string[]) =>
    (await Promise.all(ids.map((id) => placeOf(id)))).flatMap((place) => place.folder ?? [])

  /** The chat itself, or a helper it or one of its helpers started. */
  async function letIn(id: string, ids: readonly string[]) {
    const seen = new Set<string>()
    for (let at: string | undefined = id; at && SESSION_ID.test(at) && !seen.has(at); at = (await placeOf(at)).parent) {
      if (ids.includes(at)) return true
      seen.add(at)
    }
    return false
  }

  /**
   * The folders below uploads that belong to the chats let in: what this phone wrote, and what those chats' answers name.
   * The app keeps the attachments of every chat there.
   */
  const uploaded = new Set<string>()
  /** The folder below uploads that holds `target`, "" for the uploads folder itself; undefined outside of it. */
  async function uploadOf(target: string) {
    const base = await temporary()
    const uploads = base ? ((await real(join(base, "uploads"))) ?? join(base, "uploads")) : undefined
    if (!uploads || (target !== uploads && !target.startsWith(`${uploads}${sep}`))) return undefined
    return relative(uploads, target).split(sep)[0]
  }

  /** Files only from the folders the chats let in work in, and of the uploads only their own. */
  async function chatFilesAllowed(dir: unknown, ids: readonly string[]) {
    const target = typeof dir === "string" && dir ? await real(dir) : undefined
    if (!target) return false
    const upload = await uploadOf(target)
    if (upload !== undefined) return uploaded.has(upload)
    return directoryAllowed(target, await chatFolders(ids), {
      home: (await real(options.home ?? homedir())) ?? options.home ?? homedir(),
    })
  }

  /**
   * What a message brings along when single chats are let in. The server reads any `file:` address on the computer, so it
   * must lie where this phone may read. Skills stay shut here, and one is asked for by its name.
   */
  async function attachedAllowed(message: Entry | undefined, ids: readonly string[]) {
    if (!message) return false
    if (message.skills !== undefined && !(Array.isArray(message.skills) && message.skills.length === 0)) return false
    if (message.files === undefined) return true
    if (!Array.isArray(message.files)) return false
    const allowed = await Promise.all(
      (message.files as Array<Entry | null>).map(async (file) => {
        const uri = file?.uri
        if (typeof uri !== "string") return false
        if (uri.startsWith("data:")) return true
        const media = MEDIA_REF.exec(uri)?.[1]
        if (media) return shown.has(media)
        const target = filePath(uri)
        return target !== undefined && chatFilesAllowed(target, ids)
      }),
    )
    return allowed.every(Boolean)
  }

  /** A folder a request only names. A chat let in by itself may work where no files are ever shown, such as home. */
  async function namedAllowed(dir: unknown) {
    const ids = only()
    if (ids && typeof dir === "string") {
      const target = await real(dir)
      if (target && (await chatFolders(ids)).includes(target)) return true
    }
    return folderAllowed(dir)
  }

  /** A part of the way to a chat's folder that is there is a real folder, not a link; one not there yet is fine. */
  const realOrMissing = (part: string) =>
    lstat(part).then(
      (found) => found.isDirectory() && !found.isSymbolicLink(),
      (error: NodeJS.ErrnoException) => error.code === "ENOENT",
    )
  /** Every part of `<home>/OpenRho/Chats` and the chat's own folder that exists is a real folder, no link out. */
  async function realWay(home: string, dir: string) {
    const chats = join(home, ...FOLDER)
    return (await Promise.all([dirname(chats), chats, dir].map(realOrMissing))).every(Boolean)
  }
  // The engine writes a chat's folder from the home as it is spelled (Global.home), so a stored or named path is
  // compared with that home; an existing folder is compared after realpath, with the real home (folderAllowed).
  /** A chat the engine knows whose own folder is gone: the way there that exists is real folders, no link out. */
  async function missingChatFolder(dir: unknown) {
    if (typeof dir !== "string" || !dir) return false
    const home = options.home ?? homedir()
    if (!chatFolderAllowed(dir, home) || (await real(dir))) return false
    return realWay(home, dir)
  }
  /** The folder is a real directory inside a project root, a worktree, the uploads folder, or a chat of the Chat side. */
  async function folderAllowed(dir: unknown) {
    // Decided before anything that opens a folder to the whole account.
    const ids = only()
    if (ids) return chatFilesAllowed(dir, ids)
    if (typeof dir !== "string" || !dir) return false
    const target = await real(dir)
    if (!target) return false
    const home = (await real(options.home ?? homedir())) ?? options.home ?? homedir()
    if (chatFolderAllowed(target, home)) return true
    const base = await temporary()
    const uploads = base ? ((await real(join(base, "uploads"))) ?? join(base, "uploads")) : undefined
    return inProject(target, { home, uploads })
  }
  /** A chat the engine knows: its folder is there, or its own folder is gone and the way there is real folders. */
  async function knownChat(dir: unknown) {
    return (await folderAllowed(dir)) || missingChatFolder(dir)
  }
  /** A Chat chat starts in a folder not there yet: only the Chat agent, its own name, and no link on the way there. */
  async function chatStartAllowed(
    said: Record<string, unknown> | undefined,
    location: { directory?: unknown } | undefined,
  ) {
    if (said?.agent !== RhoChat.agentID) return false
    const dir = location?.directory
    if (typeof dir !== "string" || !CHAT_FOLDER_NAME.test(basename(dir))) return false
    const home = options.home ?? homedir()
    if (!chatFolderAllowed(dir, home) || (await real(dir))) return false
    return realWay(home, dir)
  }

  /** Inside a project, the uploads folder left out. */
  async function projectFolder(dir: string) {
    const target = await real(dir)
    const base = await temporary()
    const uploads = base ? await real(join(base, "uploads")) : undefined
    if (!target || (uploads && (target === uploads || target.startsWith(`${uploads}${sep}`)))) return false
    return inProject(target, {
      home: (await real(options.home ?? homedir())) ?? options.home ?? homedir(),
    })
  }

  // A chat is reachable when its stored folder is, or when the engine knows it and that folder is gone; answers are
  // kept briefly so a list costs one lookup per chat.
  const chats = new Map<string, { at: number; allowed: Promise<boolean>; no?: boolean }>()
  const remember = (id: string, allowed: Promise<boolean>) => {
    if (chats.size > 1000) chats.clear()
    const kept: { at: number; allowed: Promise<boolean>; no?: boolean } = { at: Date.now(), allowed }
    chats.set(id, kept)
    void allowed.then(
      (yes) => (kept.no = !yes),
      () => (kept.no = true),
    )
    return allowed
  }
  function chatAllowed(id: string) {
    if (!SESSION_ID.test(id)) return Promise.resolve(false)
    const ids = only()
    if (ids) return letIn(id, ids)
    const cached = chats.get(id)
    if (cached && Date.now() - cached.at < (cached.no ? 0 : CACHE_MS)) return cached.allowed
    return remember(
      id,
      api(`/api/session/${id}`).then(
        async (response) => {
          if (!response.ok) return false
          const read = (await response.json()) as {
            data?: { location?: { directory?: unknown } }
            location?: { directory?: unknown }
          }
          return knownChat((read.data ?? read).location?.directory)
        },
        () => false,
      ),
    )
  }
  // Media blobs are keyed by the sha256 of their bytes, not by chat, so a blob is served (or attached to a prompt)
  // only once a reachable chat's answer has shown its hash to the phone.
  const shown = new Set<string>()
  const note = (text: string) => {
    for (const match of text.matchAll(MEDIA_MENTION)) {
      if (shown.size > 10_000) shown.clear()
      shown.add(match[1])
    }
    if (!only()) return
    for (const match of text.matchAll(UPLOAD_MENTION)) {
      if (uploaded.size > 10_000) uploaded.clear()
      uploaded.add(match[1])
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
    // With single chats let in, what names no chat is about the rest of the computer.
    if (ids.size === 0 && only()) return false
    return (await Promise.all([...ids].map(chatAllowed))).every(Boolean)
  }
  /**
   * Whether a record or an event may go to the phone. With single chats let in, the chat it is about decides: a chat
   * another one started, wrote to or was copied from names that one for good, and a text can quote any id.
   */
  const passes = (value: Entry | undefined, text: string) => {
    const form = value?.form as Entry | undefined
    const about = value?.sessionID ?? form?.sessionID ?? value?.id
    const id = only() && typeof about === "string" ? about.replace(/^openrho:/, "") : undefined
    return id && SESSION_ID.test(id) ? chatAllowed(id) : mentionsAllowed(text)
  }
  /** Seeds the chat answers from a list that carries each chat's folder, then keeps the reachable entries. */
  async function keep(items: unknown[]) {
    for (const item of items as Array<{ id?: unknown; folder?: unknown; location?: { directory?: unknown } }>) {
      const id = typeof item?.id === "string" ? item.id.replace(/^openrho:/, "") : undefined
      const folder = item?.location?.directory ?? item?.folder
      // With single chats let in the folder does not decide, and this answer would be wrong once the rest is open.
      if (id && SESSION_ID.test(id) && typeof folder === "string" && !chats.has(id) && !only())
        remember(id, knownChat(folder))
    }
    const verdicts = await Promise.all(items.map((item) => passes(item as Entry, JSON.stringify(item))))
    return items.filter((_, index) => verdicts[index])
  }
  /** A list answer with the unreachable chats left out (arrays under data, sessions or items, or a map keyed by chat id). */
  async function pruned(response: Response) {
    if (!response.ok) return response
    const body = (await response.json()) as unknown
    const prune = async (value: unknown): Promise<unknown> => {
      if (Array.isArray(value)) return keep(value)
      if (!value || typeof value !== "object") return value
      const entries = await Promise.all(
        Object.entries(value).map(async ([key, inner]) => {
          if (SESSION_ID.test(key)) return (await chatAllowed(key)) ? [key, inner] : undefined
          return [key, key === "data" || key === "sessions" || key === "items" ? await prune(inner) : inner]
        }),
      )
      return Object.fromEntries(entries.filter((entry): entry is [string, unknown] => entry !== undefined))
    }
    return Response.json(await prune(body), {
      status: response.status,
      headers: { "content-type": "application/json" },
    })
  }
  /** The live event stream without any event that mentions an unreachable chat. */
  function filtered(response: Response) {
    if (!response.ok || !response.body) return response
    const decoder = new TextDecoder()
    const encoder = new TextEncoder()
    let buffer = ""
    const body = response.body.pipeThrough(
      new TransformStream<Uint8Array, Uint8Array>({
        async transform(chunk, controller) {
          buffer += decoder.decode(chunk, { stream: true })
          for (let at = buffer.indexOf("\n\n"); at >= 0; at = buffer.indexOf("\n\n")) {
            const block = buffer.slice(0, at + 2)
            buffer = buffer.slice(at + 2)
            const event = eventOf(block)
            if (event === null || event?.type === "server.connected" || (await passes(event?.data as Entry, block))) {
              note(block)
              controller.enqueue(encoder.encode(block))
            }
          }
        },
        async flush(controller) {
          if (buffer && (await passes(eventOf(buffer)?.data as Entry, buffer))) {
            note(buffer)
            controller.enqueue(encoder.encode(buffer))
          }
        },
      }),
    )
    return new Response(body, { status: response.status, headers: response.headers })
  }

  /** A relayed upload's existing folders resolve inside the real uploads folder, and it never writes through a symlink. */
  async function uploadTargetAllowed(target: string, base: string) {
    const uploads = join(base, "uploads")
    await mkdir(uploads, { recursive: true, mode: 0o700 }).catch(() => undefined)
    const folder = await lstat(uploads).catch(() => undefined)
    if (!folder?.isDirectory() || folder.isSymbolicLink() || (process.getuid && folder.uid !== process.getuid()))
      return false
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

  /** The timers of reachable folders, without what they do: a prompt or a command can hold anything. */
  async function timers(answer: Response) {
    if (!answer.ok) return new Response(null, { status: answer.status })
    const list = entries(((await answer.json()) as { data?: unknown }).data)
    const reachable = await Promise.all(list.map((item) => folderAllowed(item.directory)))
    return Response.json({ data: list.filter((_, index) => reachable[index]).map(shortTimer) })
  }

  async function timerAllowed(id: string) {
    const answer = await api(`${TIMERS}/${id}`)
    if (!answer.ok) return false
    return folderAllowed(((await answer.json()) as { data?: Entry }).data?.directory)
  }

  async function questionAllowed(id: string) {
    const answer = await api("/api/question?done=true")
    if (!answer.ok) return false
    const row = entries(((await answer.json()) as { data?: unknown }).data).find((item) => item.id === id)
    if (row === undefined || !(await passes(row, JSON.stringify(row)))) return false
    if (typeof row.sessionID === "string") phoneTouched(row.sessionID)
    return true
  }

  const json = (body: ArrayBuffer | undefined) => {
    try {
      return body?.byteLength ? (JSON.parse(new TextDecoder().decode(body)) as Record<string, unknown>) : {}
    } catch {
      return undefined
    }
  }

  /** Only the projects the chats let in work in. */
  async function chatProjects(answer: Response, ids: readonly string[]) {
    if (!answer.ok) return answer
    const list = entries(await answer.json())
    const folders = await chatFolders(ids)
    const holds = async (project: Entry) => {
      const places = [project.canonical, ...(Array.isArray(project.sandboxes) ? project.sandboxes : [])]
      const known = await Promise.all(places.map((place) => (typeof place === "string" ? real(place) : undefined)))
      // A chat can work deeper in its project.
      return known.some(
        (root) =>
          root && folders.some((folder) => `${folder}${sep}`.startsWith(root.endsWith(sep) ? root : `${root}${sep}`)),
      )
    }
    const kept = await Promise.all(list.map(holds))
    return Response.json(list.filter((_, index) => kept[index]))
  }

  let before: readonly string[] | undefined
  return async (request: Request) => {
    const url = new URL(request.url)
    const ids = only()
    // What the phone was shown of a chat that ended, or of the whole computer, is not its to fetch any more.
    if (ids && narrowed(before, ids)) {
      shown.clear()
      uploaded.clear()
    }
    before = ids
    if (ids && !chatRouteAllowed(request.method, url.pathname)) return refused()
    if (ids && PLACED.has(url.pathname) && !url.searchParams.has("location[directory]")) {
      const [folder] = await chatFolders(ids)
      if (!folder) return refused()
      url.searchParams.set("location[directory]", folder)
    }
    const body = request.method === "GET" || request.method === "HEAD" ? undefined : await request.arrayBuffer()
    if (url.pathname.startsWith("/v1/")) {
      // A new chat names its folder, and it must be one of this computer's projects; an existing chat must be in one.
      if (request.method === "POST" && url.pathname === "/v1/sessions" && !(await folderAllowed(json(body)?.folder)))
        return refused()
      const chat = /^\/v1\/sessions\/([^/]+)/.exec(url.pathname)?.[1]
      if (chat !== undefined && !(await chatAllowed(safeDecode(chat).replace(/^openrho:/, "")))) return refused()
      // This door knows no "in this chat", so a lasting yes stays with the computer: see the reply below.
      if (ids && json(body)?.decision === "allow_always") return refused()
      if (chat !== undefined) phoneTouched(safeDecode(chat).replace(/^openrho:/, ""))
      const answer = await sessions(
        new Request(request.url, { method: request.method, headers: request.headers, body, signal: request.signal }),
      )
      return request.method === "GET" && url.pathname === "/v1/sessions" ? pruned(answer) : answer
    }
    if (!remoteRouteAllowed(request.method, url.pathname)) return refused()
    let phone: string | undefined
    let name: string | undefined
    if (phoneRequired(request.method, url.pathname)) {
      const box = askFrom(request.headers.get(ASK_HEADER))
      const proof = box && options.door?.unseal(box)
      const wanted = asked(request.method, `${url.pathname}${url.search}`, body ? new Uint8Array(body) : undefined)
      // The phone tells this apart from a folder it may not reach: it reads the lock again, or asks for the digits.
      if (proof?.action !== "ask" || proof.text !== wanted)
        return Response.json({ error: "phone_not_let_in" }, { status: 403 })
      phone = box?.phoneKey
      name = proof.phone
    }
    if (url.pathname.startsWith("/api/experimental/push/")) {
      const id = phone && options.door?.pushID(phone)
      if (!id) return refused()
      const own = `/api/experimental/push/device/${id}`
      if (url.pathname !== own || url.search) return refused()
      // Taken off the list while it was signing on: its notices go too.
      const ended = async () => {
        if (request.method !== "PUT" || options.door?.phones().some((known) => known.key === phone)) return false
        await api(own, { method: "DELETE" })
        return true
      }
      // Without the phone's own signal: one that hangs up would otherwise end this call after its sign-on is written
      // and before it is looked at again.
      const answer = await api(own, {
        method: request.method,
        headers: { "content-type": "application/json", [FROM_AWAY_HEADER]: "1" },
        body,
      }).catch(async (error) => {
        await ended()
        throw error
      })
      return (await ended()) ? refused() : answer
    }

    const keys = [...url.searchParams.keys()].filter((key) => key === "location" || key.startsWith("location["))
    const folders = url.searchParams.getAll("location[directory]")
    if (keys.some((key) => key !== "location[directory]") || folders.length > 1) return refused()
    const files = url.pathname.startsWith("/api/fs/") || url.pathname === "/api/experimental/fs/write"
    if (files && folders.length === 0) return refused()
    if (folders.length === 1 && !(await (files ? folderAllowed : namedAllowed)(folders[0]))) return refused()
    // The folder a chat works in can hold the uploads folder, so what is read in it is looked at too.
    if (ids && files && request.method === "GET") {
      const within = url.pathname.startsWith("/api/fs/read/")
        ? safeDecode(url.pathname.slice("/api/fs/read/".length))
        : (url.searchParams.get("path") ?? "")
      const target = resolve(folders[0], within)
      if (url.searchParams.getAll("path").length > 1) return refused()
      if ((await real(target)) && !(await chatFilesAllowed(target, ids))) return refused()
    }
    // `gh` runs in the folder: it must be named, and be a project, never the uploads folder a phone writes in itself.
    if (url.pathname === "/api/vcs/pull-request" && (folders.length === 0 || !(await projectFolder(folders[0]))))
      return refused()
    // One chat's pushed branches: only of a chat whose folder is reachable.
    const pushed = url.pathname === "/api/vcs/pushed" ? url.searchParams.getAll("sessionID") : []
    if (pushed.length > 1 || (pushed.length === 1 && !(await chatAllowed(pushed[0])))) return refused()
    const directories = url.searchParams.getAll("directory")
    if (directories.length > 1 || (directories.length === 1 && !(await namedAllowed(directories[0])))) return refused()
    // A route about one chat answers only for a chat whose folder is reachable.
    const chat = /^\/api\/(?:experimental\/)?session\/([^/]+)/.exec(url.pathname)?.[1]
    if (chat !== undefined && chat !== "active" && !(await chatAllowed(chat))) return refused()
    if (chat !== undefined) phoneTouched(chat)
    const media = /^\/api\/experimental\/media\/([^/]+)$/.exec(url.pathname)?.[1]
    if (media !== undefined && !shown.has(media)) return refused()
    if (chat !== undefined && body?.byteLength && !mediaShown(new TextDecoder().decode(body))) return refused()
    // A chat's connectors name a chat in the query or the body, and only a chat this phone reaches answers.
    if (url.pathname === "/api/experimental/chat-connectors") {
      const said = json(body)
      const named =
        request.method === "GET"
          ? url.searchParams.getAll("sessionID")
          : [typeof said?.sessionID === "string" ? said.sessionID : ""]
      if (named.length !== 1 || !(await chatAllowed(named[0]))) return refused()
      phoneTouched(named[0])
    }

    // From away a person can make a chat ask more, or end "Just go". Starting it stays with the computer itself.
    if (request.method === "PUT" && /^\/api\/session\/[^/]+\/guard$/.test(url.pathname)) {
      const choice = json(body)?.choice as { mode?: unknown } | undefined
      if (choice !== undefined && choice?.mode !== "ask" && choice?.mode !== "big") return refused()
      // A chat let in by itself never gets new rights from the phone.
      if (ids && choice?.mode !== "ask") return refused()
    }
    // Nor a yes that reaches past this chat and stays once it has left the phone: here it is once, no, or in this chat.
    if (ids && /^\/api\/session\/[^/]+\/permission\/[^/]+\/reply$/.test(url.pathname)) {
      const reply = json(body)
      if (reply?.decision === "always") {
        if (reply.scope !== "chat") return refused()
        // A question with a rule to save saves it for the project, whatever the scope says.
        const asked = await api(url.pathname.replace(/\/reply$/, ""), { signal: request.signal })
        if (!asked.ok) return asked
        const question = ((await asked.json()) as { data?: { save?: readonly string[] } }).data
        if (!question || question.save?.length) return refused()
      }
    }
    if (ids && request.method === "POST" && /^\/api\/session\/[^/]+\/prompt$/.test(url.pathname))
      if (!(await attachedAllowed(json(body), ids))) return refused()

    // A chat let in by itself can get a new name from the phone, never new rights.
    if (ids && request.method === "PATCH" && /^\/api\/session\/[^/]+$/.test(url.pathname)) {
      const fields = Object.keys(json(body) ?? { unreadable: true })
      if (fields.some((field) => field !== "title")) return refused()
    }

    // Creating or moving a chat names its folder in the body. Only a Chat chat may start in a folder not made yet.
    const creates = request.method === "POST" && url.pathname === "/api/session"
    if (creates || (request.method === "POST" && /^\/api\/session\/[^/]+\/move$/.test(url.pathname))) {
      const said = json(body)
      const location = said?.location as { directory?: unknown } | undefined
      const allowed = location === undefined ? !creates : await folderAllowed(location?.directory)
      if (!allowed && (!creates || !(await chatStartAllowed(said, location)))) return refused()
    }
    if (url.pathname === "/api/experimental/fs/write") {
      const paths = url.searchParams.getAll("path")
      const base = await temporary()
      if (paths.length !== 1 || !uploadAllowed(paths[0], base) || !(await uploadTargetAllowed(paths[0], base)))
        return refused()
      if (ids) {
        const upload = relative(join(base, "uploads"), paths[0]).split(sep)[0]
        // A folder that is there and not this phone's holds what another chat was given.
        if (!uploaded.has(upload) && (await real(join(base, "uploads", upload)))) return refused()
        uploaded.add(upload)
      }
    }

    // One question is reached only when its chat is: the phone's list leaves the others out.
    const question = QUESTION.exec(url.pathname)?.[1]
    if (question !== undefined && (url.search || !(await questionAllowed(safeDecode(question))))) return refused()

    // One timer is reached only when its folder is: the phone's list leaves the others out.
    const timer = TIMER.exec(url.pathname)?.[1]
    if (timer !== undefined && (url.search || !(await timerAllowed(timer)))) return refused()

    const headers = new Headers()
    for (const kept of PASSED) {
      const value = request.headers.get(kept)
      if (value !== null) headers.set(kept, value)
    }
    const answer = await api(`${url.pathname}${url.search}`, {
      method: request.method,
      headers,
      // A piece of a folder is somebody's file: it passes as it is.
      body: url.pathname.startsWith("/api/experimental/keep-running/") ? body : withoutMark(body),
      signal: request.signal,
    })
    if (CHANGES.test(url.pathname) && request.method !== "GET") {
      const may = answer.ok && url.pathname.endsWith("/may") ? ` (${String(json(body)?.may)})` : ""
      options.log?.(`The phone "${name}" asked for ${request.method} ${url.pathname}${may}: ${answer.status}`)
      // What comes back is a timer whole, its prompt or command too. The phone reads the list again.
      if (timer !== undefined) return new Response(null, { status: answer.ok ? 204 : answer.status })
    }
    if (request.method !== "GET") return answer
    if (ids && url.pathname === "/api/project") return chatProjects(answer, ids)
    // None can be given from the phone here, so it offers none.
    if (ids && url.pathname === "/api/command" && answer.ok)
      return Response.json({ ...((await answer.json()) as Entry), data: [] })
    // The phone then leaves out what it cannot do here, such as a new chat.
    if (ids && url.pathname === "/api/info" && answer.ok)
      return Response.json({ ...((await answer.json()) as Entry), reach: "chats" })
    if (url.pathname === TIMERS) return timers(answer)
    if (url.pathname === "/api/event") return filtered(answer)
    if (LISTS.has(url.pathname)) return pruned(answer)
    const trim = TRIMMED[url.pathname]
    if (trim) return trimmed(answer, trim)
    return chat !== undefined && chat !== "active" ? noted(answer) : answer
  }
}

/** The event of a stream's block; null for the lines that keep the stream open, undefined when it cannot be read. */
function eventOf(block: string) {
  const lines = block.split("\n").filter((line) => line !== "" && !line.startsWith(":"))
  if (lines.length === 0) return null
  const data = lines.filter((line) => line.startsWith("data:"))
  // More than one line of data is not how this server writes an event.
  if (data.length !== 1) return undefined
  try {
    return JSON.parse(data[0].slice("data:".length)) as Entry | undefined
  } catch {
    return undefined
  }
}

/** Where a `file:` address points, read the way the server reads an attachment. */
function filePath(uri: string) {
  try {
    const url = new URL(uri)
    if (url.protocol !== "file:") return undefined
    url.search = ""
    url.hash = ""
    return fileURLToPath(url)
  } catch {
    return undefined
  }
}

const QUESTION = /^\/api\/question\/([^/]+)/
const TIMERS = "/api/experimental/automation"
const TIMER = /^\/api\/experimental\/automation\/([^/]+)/
/** What a phone changes for the whole computer: the computer's log says which phone, and what. */
const CHANGES = /^\/api\/experimental\/(?:automation|mcp)\//

type Entry = Record<string, unknown>

/** An event a timer waits for can carry arguments: only that it waits for one goes along. */
const shortTimer = ({ id, name, trigger, tz, status, nextDueAt, lastRunAt, lastOutcome, running }: Entry) => ({
  id,
  name,
  trigger: (trigger as Entry | undefined)?.type === "event" ? { type: "event" } : trigger,
  tz,
  status,
  nextDueAt,
  lastRunAt,
  lastOutcome,
  running,
})
const entries = (value: unknown) =>
  Array.isArray(value) ? value.filter((item): item is Entry => !!item && typeof item === "object") : []
const NAMED = new Set<unknown>(PROVIDERS)
const each = (trim: (item: Entry) => Entry) => (data: unknown) => entries(data).map(trim)

/**
 * What the account's relay may see of these lists, field by field, in the shape the API has at home: no key, no folder,
 * no skill text, no error text (it can quote an address), and no name of an account a provider is signed in with. The
 * names a person gave their keys go along only where the phone can pick one.
 */
const TRIMMED: Record<string, (data: unknown) => unknown> = {
  "/api/vcs/pull-request": (data) => data,
  "/api/skill": each(({ id, name, description, autoinvoke, on }) => ({
    id,
    name,
    description,
    autoinvoke,
    on,
    path: "",
    content: "",
  })),
  "/api/mcp": each(({ name, title, integrationID, status, may }) => {
    const state = (status as Entry | undefined)?.status
    return {
      name,
      title,
      integrationID,
      may,
      status: { status: state, ...(state === "failed" || state === "needs_auth" ? { error: "" } : {}) },
    }
  }),
  "/api/experimental/chat-connectors": (data) => {
    const found = data && typeof data === "object" ? (data as Entry) : {}
    return {
      connectors: entries(found.connectors).map(({ server, name, does, connected, on, tokens }) => ({
        server,
        name,
        does,
        connected,
        on,
        tokens,
      })),
      most: found.most,
      finding: found.finding,
    }
  },
  "/api/integration": each(({ id, name, connections }) => ({
    id,
    name,
    methods: [],
    connections: entries(connections).map((connection) =>
      connection.type === "credential"
        ? {
            type: "credential",
            id: connection.id,
            method: connection.method,
            label: NAMED.has(id) ? connection.label : "",
          }
        : { type: "env", name: "" },
    ),
  })),
}

async function trimmed(response: Response, trim: (data: unknown) => unknown) {
  if (!response.ok) return new Response(null, { status: response.status })
  const body = (await response.json()) as { data?: unknown }
  return Response.json({ data: trim(body.data) })
}

const safeDecode = (value: string) => {
  try {
    return decodeURIComponent(value)
  } catch {
    return ""
  }
}
