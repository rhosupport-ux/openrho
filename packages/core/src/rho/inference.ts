import type { Fetch } from "./device"
import { randomUUID } from "node:crypto"
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { Flock } from "@openrho/util/flock"
import { CloudRefusal, createInferenceKey, revokeInferenceKey } from "./account"
import type { CredentialVault } from "./credential-vault"
import { cloudBase } from "./device"

type Session = { url: string; sessionId: string; token: string }
// `client: "openrho"`: minted as OpenRho's own key (account.ts), the only kind the cloud lets reach a linked Claude account.
// Records written before keys were marked have none.
type Stored = { sessionId: string; url: string; id: string; baseUrl: string; client?: "openrho" }
/**
 * A request for a key gives up after 15 seconds, so one this old is over: a key the cloud does not list by then was
 * never made. Without an end to the doubt, one lost answer would keep this computer from ever signing in again.
 */
const UNSURE_FOR_MS = 60_000
const accountFor = (id: string) => `rho-inference-${id}`

function writeRecord(path: string, value: unknown) {
  const temporary = `${path}.${process.pid}.tmp`
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
  renameSync(temporary, path)
}

/**
 * A key is returned by the cloud only once. The journal is written before requesting it, so even a lost response
 * cannot silently lead to a second key. Recovery must resolve a pending entry before another mint is allowed.
 */
export async function provisionInferenceKey(session: Session, vault: CredentialVault, home: string, send: Fetch = fetch) {
  const url = cloudBase(session.url)
  if (!/^[A-Za-z0-9-]{1,100}$/.test(session.sessionId)) throw new Error("Invalid session identifier")
  mkdirSync(home, { recursive: true })
  return Flock.withLock("rho-inference", async () => {
    const path = join(home, "inference.json")
    const pending = join(home, "inference-pending.json")
    let journal: Partial<Stored> | undefined
    try {
      const value: unknown = JSON.parse(readFileSync(pending, "utf8"))
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid journal")
      journal = value as Partial<Stored>
    }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("Invalid pending inference key record") }
    let previous: Stored | undefined
    try {
      const value: unknown = JSON.parse(readFileSync(path, "utf8"))
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid record")
      previous = value as Stored
    }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("Invalid inference key record") }
    if (journal) {
      // A matching committed record plus the vault secret proves only the journal cleanup was interrupted.
      if (!previous || !journal.id || journal.id !== previous.id || journal.sessionId !== session.sessionId ||
          journal.url !== url || previous.sessionId !== session.sessionId || previous.url !== url ||
          !(await vault.get(accountFor(session.sessionId)))) {
        throw new Error("Your last sign-in is still being tidied up (key creation pending). Wait a minute, then sign in again.")
      }
      rmSync(pending, { force: true })
    }
    if (previous) {
      if (previous.sessionId !== session.sessionId || previous.url !== url || typeof previous.id !== "string" || typeof previous.baseUrl !== "string") {
        throw new Error("The stored inference key belongs to a different or invalid session")
      }
      const baseUrl = cloudBase(previous.baseUrl)
      const token = await vault.get(accountFor(session.sessionId))
      if (!token) throw new Error("The stored inference key is missing from secure storage")
      return { token, baseUrl }
    }
    const label = `rho-${randomUUID()}`
    writeRecord(pending, { sessionId: session.sessionId, url, label })
    const key = await createInferenceKey(url, session.token, label, send).catch((error: unknown) => {
      // Refused (4xx): no key was made, so nothing is pending and the next sign-in may ask again.
      if (error instanceof CloudRefusal && error.status >= 400 && error.status < 500) rmSync(pending, { force: true })
      throw error
    })
    writeRecord(pending, { sessionId: session.sessionId, url, label, id: key.id })
    try {
      await vault.set(accountFor(session.sessionId), key.token)
      writeRecord(path, { sessionId: session.sessionId, url, id: key.id, baseUrl: key.baseUrl, ...(key.openrho ? { client: "openrho" as const } : {}) })
    } catch (error) {
      const revoked = await revokeInferenceKey(url, session.token, key.id, send)
      const cleared = await vault.delete(accountFor(session.sessionId)).then(() => true, () => false)
      if (revoked && cleared) rmSync(pending, { force: true })
      throw error
    }
    rmSync(pending, { force: true })
    return { token: key.token, baseUrl: cloudBase(key.baseUrl) }
  }, { dir: join(home, ".locks"), timeoutMs: 15_000 })
}

/** Resolve a known pending key without ever deleting an unrelated key or assuming an absent listing is final. */
export async function recoverPendingInferenceKey(session: Session, vault: CredentialVault, home: string, send: Fetch = fetch): Promise<"cleared" | "pending"> {
  const url = cloudBase(session.url)
  if (!/^[A-Za-z0-9-]{1,100}$/.test(session.sessionId)) throw new Error("Invalid session identifier")
  mkdirSync(home, { recursive: true })
  return Flock.withLock("rho-inference", async () => {
    const pending = join(home, "inference-pending.json")
    let journal: { sessionId?: unknown; url?: unknown; label?: unknown; id?: unknown }
    try {
      const value: unknown = JSON.parse(readFileSync(pending, "utf8"))
      if (!value || typeof value !== "object" || Array.isArray(value)) return "pending"
      journal = value
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return "cleared"
      return "pending"
    }
    const settled = Date.now() - statSync(pending).mtimeMs > UNSURE_FOR_MS
    if (journal.sessionId !== session.sessionId || journal.url !== url || typeof journal.label !== "string" || !/^rho-[A-Za-z0-9-]+$/.test(journal.label)) return "pending"
    // Never revoke a key referenced by a committed record; provisionInferenceKey resolves its journal safely.
    try { readFileSync(join(home, "inference.json")); return "pending" }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") return "pending" }
    let id = typeof journal.id === "string" && journal.id ? journal.id : undefined
    if (!id) {
      try {
        const response = await send(`${url}/v1/inference/keys`, {
          method: "GET", headers: { authorization: `Bearer ${session.token}` }, redirect: "error", signal: AbortSignal.timeout(15_000),
        })
        if (!response.ok) return "pending"
        const body: unknown = await response.json()
        const keys = body && typeof body === "object" ? (body as { keys?: unknown }).keys : undefined
        if (!Array.isArray(keys)) return "pending"
        const matches = keys.filter((key) => key && typeof key === "object" && key.label === journal.label && typeof key.id === "string" && key.id)
        if (matches.length === 0 && settled) {
          rmSync(pending, { force: true })
          return "cleared"
        }
        if (matches.length !== 1) return "pending"
        id = matches[0].id
      } catch { return "pending" }
    }
    if (!id || !(await revokeInferenceKey(url, session.token, id, send))) return "pending"
    try { await vault.delete(accountFor(session.sessionId)); rmSync(pending, { force: true }) }
    catch { return "pending" }
    return "cleared"
  }, { dir: join(home, ".locks"), timeoutMs: 15_000 })
}

/** Revoke the account key before deleting its locator; keep the locator if either cleanup cannot be confirmed. */
export async function forgetInferenceKey(session: Session, vault: CredentialVault, home: string, send: Fetch = fetch): Promise<boolean> {
  const url = cloudBase(session.url)
  if (!/^[A-Za-z0-9-]{1,100}$/.test(session.sessionId)) throw new Error("Invalid session identifier")
  mkdirSync(home, { recursive: true })
  return Flock.withLock("rho-inference", async () => {
    try { readFileSync(join(home, "inference-pending.json")); return false }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") return false }
    const path = join(home, "inference.json")
    let value: unknown
    try { value = JSON.parse(readFileSync(path, "utf8")) }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") return false
      try { return (await vault.probe(accountFor(session.sessionId))) === null }
      catch { return false }
    }
    if (!value || typeof value !== "object" || Array.isArray(value)) return false
    const record = value as Partial<Stored>
    if (record.sessionId !== session.sessionId || record.url !== url || typeof record.id !== "string" || !record.id) return false
    if (!(await revokeInferenceKey(url, session.token, record.id, send))) return false
    try { await vault.delete(accountFor(session.sessionId)); rmSync(path, { force: true }); return true }
    catch { return false }
  }, { dir: join(home, ".locks"), timeoutMs: 15_000 })
}

/** Read the non-secret identifier, including changes made by another rho process. */
function readInferenceRecord(session: Pick<Session, "sessionId" | "url">, home: string): Stored | null {
  const url = cloudBase(session.url)
  if (!/^[A-Za-z0-9-]{1,100}$/.test(session.sessionId)) throw new Error("Invalid session identifier")
  let value: unknown
  try { value = JSON.parse(readFileSync(join(home, "inference.json"), "utf8")) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null
    throw new Error("Invalid inference key record")
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid inference key record")
  const record = value as Partial<Stored>
  if (record.sessionId !== session.sessionId || record.url !== url || typeof record.id !== "string" || !record.id || typeof record.baseUrl !== "string") {
    throw new Error("The stored inference key belongs to a different or invalid session")
  }
  return { sessionId: session.sessionId, url, id: record.id, baseUrl: cloudBase(record.baseUrl), ...(record.client === "openrho" ? { client: "openrho" as const } : {}) }
}

/** Whether this app's stored key was minted as OpenRho's own, so the cloud lets it reach a linked Claude account. */
export function inferenceKeyReachesClaude(session: Pick<Session, "sessionId" | "url">, home: string): boolean {
  return readInferenceRecord(session, home)?.client === "openrho"
}

async function resolveInferenceKey(record: Stored, vault: CredentialVault) {
  const token = await vault.get(accountFor(record.sessionId))
  if (!token) throw new Error("The stored inference key is missing from secure storage")
  return { token, baseUrl: record.baseUrl }
}

/** Resolve a stored inference key without minting or modifying one. */
export async function readInferenceKey(session: Pick<Session, "sessionId" | "url">, vault: CredentialVault, home: string) {
  const record = readInferenceRecord(session, home)
  return record && resolveInferenceKey(record, vault)
}

/** Reuse the vault read until discovery refreshes it or the on-disk account/key changes. */
export function inferenceKeyCache(vault: CredentialVault, home: string) {
  let cached: { identity: string; key: ReturnType<typeof resolveInferenceKey> } | undefined
  function clear() { cached = undefined }
  return {
    clear,
    async read(session: Pick<Session, "sessionId" | "url">, refresh = false) {
      const record = readInferenceRecord(session, home)
      if (!record) {
        clear()
        return null
      }
      const identity = JSON.stringify([record.sessionId, record.url, record.id, record.baseUrl])
      if (!refresh && cached?.identity === identity) return cached.key
      const key = resolveInferenceKey(record, vault)
      cached = { identity, key }
      return key.catch((error) => {
        if (cached?.key === key) clear()
        throw error
      })
    },
  }
}

/** The id of the key this app chats with; undefined when it has none, and throws when its record can't be read. */
export function inferenceKeyId(session: Pick<Session, "sessionId" | "url">, home: string): string | undefined {
  return readInferenceRecord(session, home)?.id
}
