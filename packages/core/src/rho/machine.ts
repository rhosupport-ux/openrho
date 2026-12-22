/**
 * This computer as one of "your computers" on the RHOBEAR account (cloud/API.md "Your computers, no pairing"), so the
 * phone app can reach it through the cloud relay. Registering answers the computer's own connector token once
 * (`rho_mch_…`); it is kept only in the operating system's credential store, under the signed-in session, and the Rho
 * home holds only which computer it is. Signing out removes the computer from the account (DELETE) before the session
 * ends, so its token stops working.
 */
import type { Fetch } from "./device"
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Flock } from "@opencode/util/flock"
import type { CredentialVault } from "./credential-vault"
import { cloudBase } from "./device"

type Session = { url: string; sessionId: string; token: string }
export type MachineInfo = { name: string; os: string; harnesses: string[] }
/** What is on disk: which of the account's computers this is. No secret. */
export type MachineRecord = { sessionId: string; url: string; id: string; name: string }
const accountFor = (sessionId: string) => `rho-machine-${sessionId}`
const MACHINE_TOKEN = /^rho_mch_[A-Za-z0-9_-]{16,200}$/

function writeRecord(path: string, value: unknown) {
  const temporary = `${path}.${process.pid}.tmp`
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  renameSync(temporary, path)
}

const locked = <T>(home: string, fn: () => Promise<T>) => {
  mkdirSync(home, { recursive: true })
  return Flock.withLock("rho-machine", fn, { dir: join(home, ".locks"), timeoutMs: 15_000 })
}

function checked(session: Pick<Session, "sessionId" | "url">) {
  if (!/^[A-Za-z0-9-]{1,100}$/.test(session.sessionId)) throw new Error("Invalid session identifier")
  return cloudBase(session.url)
}

/** The registered computer for this session, or null; throws when the record is unreadable or another session's. */
export function readMachine(session: Pick<Session, "sessionId" | "url">, home: string): MachineRecord | null {
  const url = checked(session)
  let value: unknown
  try { value = JSON.parse(readFileSync(join(home, "machine.json"), "utf8")) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null
    throw new Error("Invalid computer record")
  }
  const record = (value && typeof value === "object" ? value : {}) as Partial<MachineRecord>
  if (record.sessionId !== session.sessionId || record.url !== url || typeof record.id !== "string" || !record.id) {
    throw new Error("The stored computer belongs to a different or invalid session")
  }
  return { sessionId: session.sessionId, url, id: record.id, name: typeof record.name === "string" ? record.name : "" }
}

async function cloud(send: Fetch, url: string, session: Session, method: string, body?: unknown) {
  return send(url, {
    method,
    headers: { authorization: `Bearer ${session.token}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  })
}

/**
 * Register this computer once and reuse it on every later start: {id, name, token}. The journal is written before the
 * POST. A refused POST keeps nothing; a token the store cannot keep is removed from the account again. A POST whose
 * answer was lost cannot be told apart from one that committed (the cloud keeps no attempt id), so the next start
 * registers again and reports `unconfirmed` (the name an extra, offline entry may carry) instead of guessing which
 * of the account's computers to delete.
 */
export async function registerMachine(session: Session, vault: CredentialVault, home: string, info: MachineInfo, send: Fetch = fetch) {
  const url = checked(session)
  return locked(home, async () => {
    const path = join(home, "machine.json")
    const pending = join(home, "machine-pending.json")
    const previous = readMachine(session, home)
    if (previous) {
      const token = await vault.get(accountFor(session.sessionId))
      if (!token) throw new Error("The stored computer token is missing from secure storage")
      return { id: previous.id, name: previous.name, token }
    }
    let unconfirmed: string | undefined
    try {
      const journal = JSON.parse(readFileSync(pending, "utf8")) as { sessionId?: unknown; url?: unknown; name?: unknown; id?: unknown }
      if (journal.sessionId === session.sessionId && journal.url === url && typeof journal.id === "string" && journal.id) {
        // The answer arrived but the token could not be kept and the computer could not be removed then: remove it now.
        const removed = await cloud(send, `${url}/v1/machines/${encodeURIComponent(journal.id)}`, session, "DELETE").then((r) => r.ok || r.status === 404, () => false)
        if (!removed) throw new Error("An earlier computer registration is still being removed from the account")
      } else if (typeof journal.name === "string") unconfirmed = journal.name
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("An earlier")) throw error
    }
    writeRecord(pending, { sessionId: session.sessionId, url, name: info.name })
    let response: Response
    try { response = await cloud(send, `${url}/v1/machines`, session, "POST", info) }
    catch (error) { throw new Error("The computer registration got no answer", { cause: error }) }
    const payload = (await response.json().catch(() => ({}))) as { machine?: { id?: unknown; name?: unknown }; token?: unknown; error?: unknown }
    if (!response.ok) {
      // A 4xx is a known refusal: nothing was made. A 5xx may have committed; the journal stays to say so.
      if (response.status < 500) rmSync(pending, { force: true })
      throw new Error(`The computer was not registered (${typeof payload.error === "string" ? payload.error : `HTTP ${response.status}`})`)
    }
    const id = payload.machine?.id
    const token = payload.token
    if (typeof id !== "string" || !id || typeof token !== "string" || !MACHINE_TOKEN.test(token)) {
      throw new Error("The computer registration answer was incomplete")
    }
    const name = typeof payload.machine?.name === "string" ? payload.machine.name : info.name
    writeRecord(pending, { sessionId: session.sessionId, url, name: info.name, id })
    try {
      await vault.set(accountFor(session.sessionId), token)
      writeRecord(path, { sessionId: session.sessionId, url, id, name })
    } catch (error) {
      const removed = await cloud(send, `${url}/v1/machines/${encodeURIComponent(id)}`, session, "DELETE").then((r) => r.ok || r.status === 404, () => false)
      const cleared = await vault.delete(accountFor(session.sessionId)).then(() => true, () => false)
      if (removed && cleared) rmSync(pending, { force: true })
      throw error
    }
    rmSync(pending, { force: true })
    return { id, name, token, ...(unconfirmed ? { unconfirmed } : {}) }
  })
}

/** A computer the RHOBEAR cloud registered for this account itself: a server it set up. */
export type ProvisionedMachine = { url: string; id: string; token: string }
const MACHINE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * A server RHOBEAR sets up is registered by the cloud when it is built (rhobear-builds spaces/image/cloud-init.yaml
 * writes `machine-provisioned.json` into this Rho home). A headless server has no credential store, so this one
 * computer token, which only answers the relay, is the file's to keep: owner-only, or it is not trusted. Null when
 * there is none or it is not a computer token for an https cloud.
 */
export function readProvisionedMachine(home: string): ProvisionedMachine | null {
  const path = join(home, "machine-provisioned.json")
  try {
    const stat = statSync(path)
    if (!stat.isFile() || (process.platform !== "win32" && (stat.mode & 0o077) !== 0)) return null
    const value = JSON.parse(readFileSync(path, "utf8")) as Partial<ProvisionedMachine>
    if (typeof value.url !== "string" || typeof value.id !== "string" || !MACHINE_ID.test(value.id)) return null
    if (typeof value.token !== "string" || !MACHINE_TOKEN.test(value.token)) return null
    return { url: cloudBase(value.url), id: value.id, token: value.token }
  } catch { return null }
}

/** The stored connector token, without registering anything; null when this session has no computer. */
export async function readMachineToken(session: Pick<Session, "sessionId" | "url">, vault: CredentialVault, home: string) {
  const record = readMachine(session, home)
  if (!record) return null
  const token = await vault.get(accountFor(session.sessionId))
  if (!token) throw new Error("The stored computer token is missing from secure storage")
  return { ...record, token }
}

/**
 * Remove this computer from the account, then drop its token and record. A delete the cloud does not confirm keeps
 * both, so a retry can finish it; a 404 means the account already removed it.
 */
export async function forgetMachine(session: Session, vault: CredentialVault, home: string, send: Fetch = fetch): Promise<boolean> {
  const url = checked(session)
  return locked(home, async () => {
    let record: MachineRecord | null
    try { record = readMachine(session, home) } catch { return false }
    if (!record) {
      try { return (await vault.probe(accountFor(session.sessionId))) === null }
      catch { return false }
    }
    const removed = await cloud(send, `${url}/v1/machines/${encodeURIComponent(record.id)}`, session, "DELETE")
      .then((r) => r.ok || r.status === 404, () => false)
    if (!removed) return false
    return dropLocal(session.sessionId, vault, home)
  })
}

/** The account already removed this computer (from the phone): forget it here with no cloud call. */
export async function forgetMachineLocally(session: Pick<Session, "sessionId" | "url">, vault: CredentialVault, home: string) {
  checked(session)
  return locked(home, () => dropLocal(session.sessionId, vault, home))
}

async function dropLocal(sessionId: string, vault: CredentialVault, home: string) {
  try {
    await vault.delete(accountFor(sessionId))
    rmSync(join(home, "machine.json"), { force: true })
    rmSync(join(home, "machine-pending.json"), { force: true })
    return true
  } catch { return false }
}
