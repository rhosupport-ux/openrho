/**
 * Signing this computer in to the RHOBEAR cloud: the computer asks, the account's phone approves the code shown
 * here, and the computer collects its own session once. The session token is kept only in the operating system's
 * credential store (credential-vault.ts); the Rho home holds who it belongs to and which cloud issued it - the token
 * is only ever sent back there.
 */
import { randomUUID } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Flock } from "@opencode/util/flock";
import { Global } from "@opencode/util/global";
import type { CredentialVault } from "./credential-vault.js";
import { cloudBase } from "./device.js";


/** What is on disk: who is signed in, to which cloud, since when. No secret. */
export interface CloudSession { url: string; email: string; signedInAt: string; sessionId: string }
export interface CloudCredential extends CloudSession { token: string }

export const rhoHome = (): string => Global.Path.data;
const parseJsonText = <T>(text: string): T => JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text) as T;
export const credentialFile = (home = rhoHome()): string => join(home, "cloud.json");

/** The signed-in account, or null when there is none or the file cannot be read as one. Holds no token. */
export function readCloudSession(home = rhoHome()): CloudSession | null {
  try {
    const row = parseJsonText<Partial<CloudSession>>(readFileSync(credentialFile(home), "utf8"));
    return typeof row.url === "string" && typeof row.email === "string" && typeof row.sessionId === "string" && row.sessionId
      ? { url: row.url, email: row.email, signedInAt: String(row.signedInAt ?? ""), sessionId: row.sessionId }
      : null;
  } catch { return null; }
}

/** Read the account locator without conflating confirmed absence with malformed or unreadable state. */
export function readCloudSessionState(home = rhoHome()): { status: "absent" } | { status: "invalid" } | { status: "present"; session: CloudSession } {
  let text: string;
  try { text = readFileSync(credentialFile(home), "utf8"); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { status: "absent" };
    return { status: "invalid" };
  }
  try {
    const row = parseJsonText<Partial<CloudSession>>(text);
    if (typeof row.url !== "string" || typeof row.email !== "string" || typeof row.sessionId !== "string" || !row.sessionId) return { status: "invalid" };
    return { status: "present", session: { url: row.url, email: row.email, signedInAt: String(row.signedInAt ?? ""), sessionId: row.sessionId } };
  } catch { return { status: "invalid" }; }
}

/** Where one local session's token is kept in the credential store: per session, so two Rho homes never share an entry. */
export const sessionAccount = (sessionId: string): string => `rho-session-${sessionId}`;

/** The session with its token, read from the credential store. Null when there is no session or no secret for it. */
export async function readCloudCredential(vault: CredentialVault, home = rhoHome()): Promise<CloudCredential | null> {
  const session = readCloudSession(home);
  if (!session) return null;
  const token = await vault.get(sessionAccount(session.sessionId));
  return token ? { ...session, token } : null;
}

function writeSession(session: CloudSession, home: string): void {
  mkdirSync(home, { recursive: true });
  const file = credentialFile(home);
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(session, null, 2)}\n`, { mode: 0o600 });
  try { chmodSync(temp, 0o600); } catch { /* Windows keeps its own ACLs */ }
  renameSync(temp, file);
}

/** Sign-in state changes one at a time across processes (the store's own lock), each one re-reading what is stored. */
const withCredentialLock = <T>(home: string, fn: () => T | Promise<T>): Promise<T> =>
  Flock.withLock("cloud-credential", async () => await fn(), { dir: join(home, ".locks"), timeoutMs: 15_000 });

/**
 * Unfinished cleanup, kept as a record of its own so a token that reached the credential store can always be found
 * again. It holds no secret (only which store entry and which cloud) and is never a sign-in: whoami and login ignore it.
 * An entry stays until the store has verifiably dropped the token and, when a revoke is possible, the cloud has ended it.
 */
interface PendingCleanup { account: string; url: string }
const pendingFile = (home: string): string => join(home, "cloud-pending.json");

function readPending(home: string): PendingCleanup[] {
  try {
    const rows = parseJsonText(readFileSync(pendingFile(home), "utf8")) as unknown;
    return Array.isArray(rows)
      ? rows.filter((r): r is PendingCleanup => !!r && typeof (r as PendingCleanup).account === "string" && typeof (r as PendingCleanup).url === "string")
      : [];
  } catch { return []; }
}

function writePending(home: string, rows: PendingCleanup[]): void {
  if (rows.length === 0) { rmSync(pendingFile(home), { force: true }); return; }
  mkdirSync(home, { recursive: true });
  const temp = `${pendingFile(home)}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(rows, null, 2)}\n`, { mode: 0o600 });
  renameSync(temp, pendingFile(home));
}

/** Ends a session on the cloud that issued it; true when it is gone. */
export type RevokeSession = (url: string, token: string) => Promise<boolean>;
export interface PendingOutcome { storeEntries: number; unrevoked: number }

/**
 * Retries every unfinished cleanup (caller holds the credential lock). An entry that is the ACTIVE session was in
 * fact committed (its journal clean-up was interrupted): it is dropped, never revoked or deleted. Reconciliation reads
 * the entry with the vault's probe, which returns null ONLY on positive evidence that no entry matches (on Linux,
 * secret-tool search lists none), so a silent Linux miss - which get reports as ambiguous - is not taken for absence.
 * A token the store can read is revoked on the cloud BEFORE the store is asked to delete it; a token that is there but
 * unreadable (a locked collection), or a store that cannot say, keeps the locator with nothing cleared or revoked, so
 * a possibly-present token is never dropped unrevoked.
 */
async function settlePending(vault: CredentialVault, home: string, revoke?: RevokeSession): Promise<PendingOutcome> {
  const left: PendingCleanup[] = [];
  const active = readCloudSession(home);
  let unrevoked = 0;
  for (const entry of readPending(home)) {
    if (active && entry.account === sessionAccount(active.sessionId)) continue;
    let token: string | null;
    // Only a store that PROVES the entry is absent finishes the cleanup without a revoke; a token that is there but
    // cannot be read (a locked collection) or a store that cannot say keeps the locator, and nothing is cleared or
    // revoked on a guess.
    try { token = await vault.probe(entry.account); } catch { left.push(entry); continue; }
    if (token === null) continue; // confirmed absent: there is nothing to revoke or delete
    // The token is readable, so the session is ended on the cloud FIRST; only then is the store asked to drop it, and
    // a delete the store does not confirm leaves the locator in place.
    if (revoke && !(await revoke(entry.url, token))) { unrevoked++; left.push(entry); continue; }
    if (await vault.delete(entry.account).then(() => false, () => true)) left.push(entry);
  }
  try { writePending(home, left); } catch { /* the entries stay as they were; the next settlement tries again */ }
  return { storeEntries: left.length, unrevoked };
}

/** Retries unfinished cleanups from earlier failed sign-ins (the same rules as logout), and says what is left. */
export async function settleCloudPending(vault: CredentialVault, home = rhoHome(), revoke?: RevokeSession): Promise<PendingOutcome> {
  if (readPending(home).length === 0) return { storeEntries: 0, unrevoked: 0 };
  mkdirSync(home, { recursive: true });
  return withCredentialLock(home, () => settlePending(vault, home, revoke));
}

export const pendingCloudCleanup = (home = rhoHome()): number => readPending(home).length;

/** Preserve the locator and token of an unkept session whose remote revocation could not be confirmed. */
export async function queueCloudCleanup(credential: { url: string; token: string }, vault: CredentialVault, home = rhoHome()): Promise<void> {
  const url = cloudBase(credential.url)
  mkdirSync(home, { recursive: true })
  await withCredentialLock(home, async () => {
    const account = sessionAccount(randomUUID())
    writePending(home, [...readPending(home), { account, url }])
    await vault.set(account, credential.token)
  })
}

/**
 * Keep a freshly collected session unless another sign-in got there first: "kept" when it is now the stored one,
 * "present" with the stored one when there already is one (the caller ends the new session; it must not be orphaned).
 * The token goes to the credential store first (under an entry of its own for this session) and the account file
 * second; the entry is written down as pending cleanup BEFORE the token is stored and only forgotten once the
 * session is kept or the store has verifiably dropped the token, so a failed rollback leaves a way to find it.
 * Throws (and keeps nothing) when the credential store cannot be used; `pending` on the error says whether a
 * store entry may still hold the token.
 */
export async function commitCloudCredential(
  credential: { url: string; email: string; token: string; signedInAt: string }, vault: CredentialVault, home = rhoHome(), revoke?: RevokeSession,
): Promise<{ result: "kept" } | { result: "present"; current: CloudSession }> {
  const url = cloudBase(credential.url);
  mkdirSync(home, { recursive: true });
  return withCredentialLock(home, async () => {
    const current = readCloudSession(home);
    if (current) return { result: "present" as const, current };
    await settlePending(vault, home, revoke);
    const sessionId = randomUUID();
    const account = sessionAccount(sessionId);
    writePending(home, [...readPending(home), { account, url }]);
    try {
      await vault.set(account, credential.token);
      writeSession({ url, email: credential.email, signedInAt: credential.signedInAt, sessionId }, home);
    } catch (error) {
      // Whatever got as far as the store is taken out again; if it will not go, the pending record keeps it findable.
      const stuck = await vault.delete(account).then(() => false, () => true);
      if (!stuck) writePending(home, readPending(home).filter((e) => e.account !== account));
      throw Object.assign(error instanceof Error ? error : new Error(String(error)), { pending: stuck });
    }
    // The sign-in is committed. A journal that cannot be cleared now is not a failed sign-in: the entry names the
    // active session, so the next settlement drops it without revoking or deleting anything.
    try { writePending(home, readPending(home).filter((e) => e.account !== account)); } catch { /* reconciled later */ }
    return { result: "kept" as const };
  });
}

/**
 * Forget the stored session, but only the one the caller meant (by its id), or (null) an account file that is not a
 * usable session at all. A newer sign-in that landed while the caller waited on the cloud stays.
 * `secretCleared` is false when the credential store could not be told to drop the token. Unfinished cleanups from
 * earlier failed sign-ins are retried too and reported in `pending`, separately for the store and the cloud.
 */
export async function forgetCloudCredential(
  sessionId: string | null, vault: CredentialVault, home = rhoHome(), revoke?: RevokeSession,
): Promise<{ removed: boolean; secretCleared: boolean; pending: PendingOutcome }> {
  mkdirSync(home, { recursive: true });
  return withCredentialLock(home, async () => {
    const pending = await settlePending(vault, home, revoke);
    const current = readCloudSession(home);
    if (sessionId === null ? current !== null : current?.sessionId !== sessionId) return { removed: false, secretCleared: true, pending };
    if (!current) { rmSync(credentialFile(home), { force: true }); return { removed: true, secretCleared: true, pending }; }
    // The token goes first, and the account file (the only way to find it again) stays until the store confirms it is gone.
    const secretCleared = await vault.delete(sessionAccount(current.sessionId)).then(() => true, () => false);
    if (!secretCleared) return { removed: false, secretCleared: false, pending };
    rmSync(credentialFile(home), { force: true });
    return { removed: true, secretCleared: true, pending };
  });
}

