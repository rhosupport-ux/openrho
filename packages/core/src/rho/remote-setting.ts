import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Flock } from "@openrho/util/flock"
import { readMachine } from "./machine"
import { readCloudSession } from "./session"

/** `ask` is there until the person answered: "first" for the question, "tell" where it was already on before we asked. */
export type RemoteSetting = { enabled: boolean; removed?: boolean; ask?: "first" | "tell"; chats?: RemoteChats }
/**
 * The chats a phone may reach while the computer as a whole stays shut (`/remote-control`), and the sign-in the person
 * let them in under. Another sign-in starts with none, and so does every later word about the whole computer.
 */
export type RemoteChats = { readonly session: string; readonly ids: readonly string[] }
const settingFile = (home: string) => join(home, "remote.json")

/**
 * Remote control is off until the person turns it on. Versions before 2.6.0 turned it on at sign-in without asking: a
 * computer they registered for this session stays reachable, and the app says so once.
 */
export function readRemoteSetting(home: string): RemoteSetting {
  let text: string
  try {
    text = readFileSync(settingFile(home), "utf8")
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT" && registered(home)
      ? { enabled: true, ask: "tell" }
      : { enabled: false, ask: "first" }
  }
  try {
    const value = JSON.parse(text) as Partial<RemoteSetting>
    const chats = value.enabled === true ? undefined : chatsFrom(value.chats)
    return {
      enabled: value.enabled === true,
      ...(value.removed === true ? { removed: true } : {}),
      // One chat let in is no answer to the question about the whole computer.
      ...(value.ask === "first" && value.enabled !== true ? { ask: value.ask } : {}),
      ...(chats ? { chats } : {}),
    }
  } catch {
    return { enabled: false, ask: "first" }
  }
}

const CHAT = /^ses_[A-Za-z0-9]{1,64}$/

function chatsFrom(value: unknown): RemoteChats | undefined {
  const { session, ids } = (value && typeof value === "object" ? value : {}) as { session?: unknown; ids?: unknown }
  if (typeof session !== "string" || !Array.isArray(ids)) return undefined
  const kept = ids.filter((id): id is string => typeof id === "string" && CHAT.test(id))
  return kept.length ? { session, ids: kept } : undefined
}

/** The chats let in one by one under this sign-in. None while the whole computer is reachable: they add nothing then. */
export const chatsLetIn = (setting: RemoteSetting, session: string | undefined): readonly string[] =>
  !setting.enabled && session !== undefined && setting.chats?.session === session ? setting.chats.ids : []

/** Lets one chat in, or ends it. Several terminals can do so at the same time. */
export function letChatIn(home: string, session: string, chat: string, open: boolean) {
  if (!CHAT.test(chat)) throw new Error("Not a chat")
  mkdirSync(home, { recursive: true })
  return locked(home, async () => {
    const setting = readRemoteSetting(home)
    if (setting.enabled) return
    const others = chatsLetIn(setting, session).filter((id) => id !== chat)
    const ids = open ? [...others, chat] : others
    write(home, {
      enabled: false,
      ...(setting.removed && !open ? { removed: true } : {}),
      ...(setting.ask ? { ask: setting.ask } : {}),
      ...(ids.length ? { chats: { session, ids } } : {}),
    })
  })
}

function registered(home: string) {
  try {
    const session = readCloudSession(home)
    return session !== null && readMachine(session, home) !== null
  } catch {
    return false
  }
}

/** The person's word about the whole computer. It ends the chats that were let in one by one. */
export function writeRemoteSetting(home: string, setting: Pick<RemoteSetting, "enabled" | "removed">) {
  mkdirSync(home, { recursive: true })
  return locked(home, async () =>
    write(home, { enabled: setting.enabled, ...(setting.removed ? { removed: true } : {}) }),
  )
}

/** A yes for one chat reads before it writes: a word about the whole computer in the same moment must not be lost. */
const locked = (home: string, run: () => Promise<void>) =>
  Flock.withLock("rho-remote-chats", run, { dir: join(home, ".locks"), timeoutMs: 15_000 })

/**
 * The phone's way in before 2.6.0 was another company's tunnel, which is gone. A computer that had it on notes that here
 * as its service starts, until the person was told once.
 */
const oldWayFile = (home: string) => join(home, "remote-old-way")
export const oldWayGone = (home: string) => existsSync(oldWayFile(home))
export const toldOldWay = (home: string) => rmSync(oldWayFile(home), { force: true })
export function noteOldWay(home: string) {
  mkdirSync(home, { recursive: true })
  writeFileSync(oldWayFile(home), "", { mode: 0o600 })
}

function write(home: string, setting: RemoteSetting) {
  mkdirSync(home, { recursive: true })
  const temporary = `${settingFile(home)}.${process.pid}.tmp`
  writeFileSync(temporary, `${JSON.stringify(setting, null, 2)}\n`, { mode: 0o600 })
  renameSync(temporary, settingFile(home))
}
