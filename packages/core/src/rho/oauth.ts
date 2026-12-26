import type { IntegrationOAuthMethodRegistration } from "@openrho/plugin/effect/integration"
import { Flock } from "@openrho/util/flock"
import { Deferred, Effect, Exit } from "effect"
import { join } from "node:path"
import { readFile } from "node:fs/promises"
import { Credential } from "../credential"
import { Integration } from "../integration"
import { OauthLoopback } from "../oauth/loopback"
import { endDeviceSession } from "./account"
import { vaultProblem, type CredentialVault } from "./credential-vault"
import { awaitDeviceApproval, cancelBrowserSignIn, cloudBase, finishBrowserSignIn, startBrowserSignIn, type BrowserMethod, type Fetch } from "./device"
import { forgetInferenceKey, inferenceKeyReachesClaude, provisionInferenceKey, recoverPendingInferenceKey } from "./inference"
import { beginSignIn, completeSignIn } from "./login"
import { forgetMachine } from "./machine"
import { forgetCloudCredential, queueCloudCleanup, readCloudCredential, readCloudSessionState, settleCloudPending } from "./session"
import { awaitClaudeLink, startClaudeLink, unlinkClaude } from "./claude-link"

const methodID = Integration.MethodID.make("device")
/** The OAuth database holds this harmless marker; the actual secrets stay in the OS vault. */
export const VAULT_MARKER = "rho-system-vault"
/** The live RHOBEAR account server; the form keeps it editable for a self-hosted cloud. */
export const DEFAULT_CLOUD = "https://api.rhobear.ai"

type Deps = {
  home: string
  vault: CredentialVault
  send?: Fetch
  label: string
  now?: () => number
  sleep?: (ms: number) => Promise<void>
  /** Test seam: how long a sign-in or marker waits for the account lifecycle lock before failing; default 15 seconds. */
  lockTimeoutMs?: number
}

const cloudField = { type: "string", key: "cloud", title: "RHOBEAR account server", format: "uri", default: DEFAULT_CLOUD, hidden: true } as const
const emailField = { type: "string", key: "email", title: "Account email", required: true } as const
const cloudOf = (answer: Record<string, unknown>) => cloudBase(typeof answer.cloud === "string" && answer.cloud.trim() ? answer.cloud : DEFAULT_CLOUD)
const emailOf = (answer: Record<string, unknown>) => {
  if (typeof answer.email !== "string" || !answer.email.trim()) throw new Error("Account email is required")
  return answer.email.trim()
}

/** Serialize the whole account transition across processes without recursively taking the cloud or inference locks. */
const lifecycleLock = (deps: Deps, signal?: AbortSignal) => ({ dir: join(deps.home, ".locks"), timeoutMs: deps.lockTimeoutMs ?? 15_000, signal })

const withAccountLifecycle = <T>(deps: Deps, fn: () => Promise<T>, signal?: AbortSignal) =>
  Flock.withLock("rho-account-lifecycle", fn, lifecycleLock(deps, signal))

const markerSession = (credential: Credential.OAuth) =>
  typeof credential.metadata?.sessionId === "string" ? credential.metadata.sessionId : undefined

/**
 * Saves a finished sign-in's marker under the lifecycle lock, and only while its session is still the account's
 * current one: a sign-out that ran after the sign-in returned retired that session, so its marker is refused rather
 * than reporting a connected account that is already signed out.
 */
const persistMarker = (deps: Deps, credential: Credential.OAuth, save: Effect.Effect<void, unknown>) =>
  Effect.acquireUseRelease(
    Effect.tryPromise(() => Flock.acquire("rho-account-lifecycle", lifecycleLock(deps))),
    () =>
      Effect.gen(function* () {
        const state = readCloudSessionState(deps.home)
        const sessionId = markerSession(credential)
        if (state.status !== "present" || !sessionId || state.session.sessionId !== sessionId)
          return yield* Effect.fail(new Error("RHOBEAR was signed out while this sign-in finished. Sign in again."))
        yield* save
      }),
    (lease) => Effect.promise(() => lease.release()),
  )

/** A confirmed sign-out ends its session, so every marker naming that session goes with the one removed. */
const sameSession = (removed: Credential.OAuth, other: Credential.OAuth) => {
  const sessionId = markerSession(removed)
  return sessionId !== undefined && markerSession(other) === sessionId
}

/**
 * A session the lifecycle callback never owned: the account lock could not be acquired (timeout, lock-directory
 * failure, or a cancellation while waiting) but the cloud has already issued this sign-in its token. That exact
 * unkept token is ended now, or journaled for retry when the cloud cannot confirm the end, so an ordinary
 * overlapping sign-out can never leave an untracked authorized device behind.
 */
async function abandonIssuedSession(deps: Deps, url: string, token: string, signal: AbortSignal, cause: unknown): Promise<never> {
  const cancelled = signal.aborted
  const revoked = await endDeviceSession(url, token, deps.send)
  if (revoked) {
    throw Object.assign(
      new Error(
        cancelled
          ? "The RHOBEAR sign-in was cancelled; its issued session was ended on the cloud"
          : "RHOBEAR sign-in could not acquire the account lock; the issued session was revoked",
      ),
      { cause },
    )
  }
  const journaled = await queueCloudCleanup({ url, token }, deps.vault, deps.home).then(() => true, () => false)
  if (!journaled) {
    throw new Error(
      "RHOBEAR sign-in could not acquire the account lock and its issued session could not be ended or journaled; restore secure storage and retry sign-in",
    )
  }
  throw new Error(
    cancelled
      ? "The RHOBEAR sign-in was cancelled; its issued session is journaled for cleanup"
      : "RHOBEAR sign-in could not acquire the account lock; its issued session is journaled for cleanup, retry sign-in after disconnect",
  )
}

/** Keep a new account session in the vault, mint its inference key, and end both if the sign-in was cancelled. */
async function keepSession(deps: Deps, url: string, email: string, token: string, signal: AbortSignal) {
  // Ownership of the issued session transfers to the lifecycle callback only once the account lock is held: a
  // failure after that point is the callback's (its own cancellation and revoke handling own the cleanup), while
  // a failure before it cannot have changed any account state and leaves the token ours to end here.
  let entered = false
  try {
    return await withAccountLifecycle(deps, async () => {
      entered = true
      const revoke = (server: string, value: string) => endDeviceSession(server, value, deps.send)
      if (signal.aborted) {
        if (!(await revoke(url, token))) await queueCloudCleanup({ url, token }, deps.vault, deps.home)
        signal.throwIfAborted()
      }
      const saved = await completeSignIn({ url, email, token, signedInAt: new Date().toISOString() }, deps.vault, deps.home, revoke)
      if (saved.result === "failed") {
        if (!saved.ended && !saved.pending) await queueCloudCleanup({ url, token }, deps.vault, deps.home)
        throw new Error(saved.ended ? "The sign-in could not be saved; its session was ended" : "The sign-in could not be ended; cleanup is pending")
      }
      if (saved.result === "present") {
        if (!saved.ended) {
          await queueCloudCleanup({ url, token }, deps.vault, deps.home)
          throw new Error("Another sign-in finished first; cleanup of the extra session is pending")
        }
        if (cloudBase(saved.current.url) !== cloudBase(url) || saved.current.email.trim().toLowerCase() !== email.trim().toLowerCase()) {
          throw new Error("A different RHOBEAR account or cloud is already connected; sign out before switching accounts")
        }
      }
      const active = await readCloudCredential(deps.vault, deps.home)
      if (!active) throw new Error("The account session is unavailable in secure storage")
      if (saved.result === "present" && active.sessionId !== saved.current.sessionId) throw new Error("The connected account changed during sign-in; try again")
      if (signal.aborted) {
        if (saved.result === "kept" && await revoke(active.url, active.token)) await forgetCloudCredential(active.sessionId, deps.vault, deps.home, revoke)
        signal.throwIfAborted()
      }
      // Resolve a lost mint response before provisioning can create another key. A committed journal is still
      // reconciled by provisionInferenceKey; every other pending state fails there without a second mint.
      await recoverPendingInferenceKey(active, deps.vault, deps.home, deps.send)
      await provisionInferenceKey(active, deps.vault, deps.home, deps.send)
      if (signal.aborted) {
        if (saved.result === "kept" && await forgetInferenceKey(active, deps.vault, deps.home, deps.send) && await revoke(active.url, active.token)) {
          await forgetCloudCredential(active.sessionId, deps.vault, deps.home, revoke)
        }
        signal.throwIfAborted()
      }
      const current = await readCloudCredential(deps.vault, deps.home)
      if (!current || current.sessionId !== active.sessionId || current.token !== active.token || cloudBase(current.url) !== cloudBase(active.url)) {
        throw new Error("The connected RHOBEAR account changed during sign-in; no credential marker was returned")
      }
      return Credential.OAuth.make({ type: "oauth", methodID: Integration.MethodID.make("device"), access: VAULT_MARKER, refresh: VAULT_MARKER, expires: 0, metadata: { sessionId: current.sessionId } })
    }, signal)
  } catch (error) {
    // Entry to the lock is the whole difference: only a sign-in that never entered it leaves an unowned session.
    if (entered) throw error
    return await abandonIssuedSession(deps, url, token, signal, error)
  }
}

/** Integration removal is session-bound: a stale marker can never revoke or erase a newer account. */
async function disconnect(deps: Deps, credential: Credential.OAuth) {
  return withAccountLifecycle(deps, async () => {
    const revoke = (server: string, value: string) => endDeviceSession(server, value, deps.send)
    const locator = readCloudSessionState(deps.home)
    const stored = locator.status === "present" ? locator.session : null
    const sessionId = credential.metadata?.sessionId
    if (locator.status === "invalid") throw new Error("The RHOBEAR account locator is unreadable or malformed; restore cloud.json or unlock secure storage, then retry disconnect")
    if (stored && typeof sessionId !== "string") throw new Error("The RHOBEAR credential has no account session identifier")
    if (stored?.sessionId === sessionId) {
      const active = await readCloudCredential(deps.vault, deps.home)
      if (!active) {
        throw new Error("The RHOBEAR account credential is missing from secure storage; restore it or unlock secure storage, then retry disconnect so cloud revocation and local cleanup can be verified")
      }
      // This computer leaves the account's computers while the session can still remove it, so its token stops working.
      if (!(await forgetMachine(active, deps.vault, deps.home, deps.send))) {
        throw new Error("This computer could not be removed from your RHOBEAR computers; disconnect was not completed")
      }
      if (!(await forgetInferenceKey(active, deps.vault, deps.home, deps.send))) {
        throw new Error("The RHOBEAR inference key could not be revoked; disconnect was not completed")
      }
      if (!(await revoke(active.url, active.token))) throw new Error("The RHOBEAR cloud session could not be ended; disconnect was not completed")
      const removed = await forgetCloudCredential(active.sessionId, deps.vault, deps.home, revoke)
      if (!removed.removed || !removed.secretCleared || removed.pending.storeEntries || removed.pending.unrevoked) {
        throw new Error("RHOBEAR credential cleanup is incomplete; disconnect was not completed")
      }
      return
    }
    if (!stored && typeof sessionId === "string") {
      const pendingPath = join(deps.home, "cloud-pending.json")
      let pendingText: string | undefined
      try { pendingText = await readFile(pendingPath, "utf8") }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("RHOBEAR cleanup journal is unreadable; restore access and retry disconnect") }
      if (pendingText !== undefined) {
        try {
          const rows: unknown = JSON.parse(pendingText)
          if (!Array.isArray(rows)) throw new Error()
          const markerAccount = `rho-session-${sessionId}`
          if (rows.some((row) => row && typeof row === "object" && (row as { account?: unknown }).account === markerAccount)) {
            throw new Error("A pending RHOBEAR cleanup matches this connection; restore cloud.json or resolve the cleanup journal before retrying disconnect")
          }
        } catch (error) {
          if (error instanceof Error && error.message.startsWith("A pending")) throw error
          throw new Error("RHOBEAR cleanup journal is malformed; restore the journal and retry disconnect")
        }
      }
      const entries = [`rho-session-${sessionId}`, `rho-inference-${sessionId}`, `rho-machine-${sessionId}`]
      let found: Array<string | null>
      try { found = await Promise.all(entries.map((account) => deps.vault.probe(account))) }
      catch { throw new Error("RHOBEAR account state cannot be verified in secure storage; unlock it or restore cloud.json, then retry disconnect") }
      if (found.some(Boolean)) throw new Error("RHOBEAR account secrets remain but cloud.json is missing; restore cloud.json and retry disconnect")
      const inferencePath = join(deps.home, "inference.json")
      try {
        const text = await readFile(inferencePath, "utf8")
        const record = JSON.parse(text) as { sessionId?: unknown }
        if (record?.sessionId === sessionId) throw new Error("The matching RHOBEAR inference locator remains; restore cloud.json and retry disconnect")
      } catch (error) {
        if (error instanceof Error && error.message.startsWith("The matching")) throw error
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("The RHOBEAR inference locator is malformed or unreadable; restore it or cloud.json and retry disconnect")
      }
      const pendingInferencePath = join(deps.home, "inference-pending.json")
      try {
        const journal = JSON.parse(await readFile(pendingInferencePath, "utf8")) as { sessionId?: unknown }
        if (journal?.sessionId === sessionId) throw new Error("A matching RHOBEAR inference cleanup is pending; restore cloud.json and resolve the journal before disconnect")
      } catch (error) {
        if (error instanceof Error && error.message.startsWith("A matching")) throw error
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw new Error("The RHOBEAR inference journal is malformed or unreadable; restore it and retry disconnect")
      }
      if (locator.status !== "absent") throw new Error("RHOBEAR account location cannot be verified; restore cloud.json and retry disconnect")
    }
    const pending = await settleCloudPending(deps.vault, deps.home, revoke)
    if (pending.storeEntries || pending.unrevoked) throw new Error("RHOBEAR credential cleanup is still pending; disconnect was not completed")
  })
}

function revokeCredential(deps: Deps, credential: Credential.OAuth) {
  return Effect.tryPromise({ try: () => disconnect(deps, credential), catch: (cause) => cause })
}

export function makeRhoOAuth(deps: Deps): IntegrationOAuthMethodRegistration {
  return {
    integrationID: "rhobear",
    method: { id: methodID, type: "oauth", label: "Approve on your phone", form: [cloudField, emailField] },
    authorize: (answer) => Effect.tryPromise({
      try: async () => {
        const email = emailOf(answer)
        const url = cloudOf(answer)
        const started = await beginSignIn(url, { email, label: deps.label, client: "rho" }, deps.vault, deps.send)
        return {
          mode: "auto" as const,
          url,
          instructions: `Approve this sign-in on your phone in OpenRho. Check code: ${started.code}`,
          expiresAt: Date.parse(started.expiresAt),
          callback: Effect.tryPromise({
            try: async (signal) => {
              const result = await awaitDeviceApproval(url, started, { fetch: deps.send, now: deps.now, sleep: deps.sleep, signal })
              if (result.status !== "approved") throw new Error(`Phone approval ${result.status}`)
              return keepSession(deps, url, email, result.token, signal)
            },
            catch: (cause) => cause,
          }),
        }
      },
      catch: (cause) => cause,
    }),
    revoke: (credential) => revokeCredential(deps, credential),
    // Signing out must end the cloud session; a failure keeps the marker and its secrets for retry.
    revokeRequired: true,
    persist: (credential, save) => persistMarker(deps, credential, save),
    retires: sameSession,
  }
}

const browserLabels: Record<BrowserMethod, string> = {
  apple: "Continue with Apple", google: "Continue with Google", github: "Continue with GitHub", email: "Email me a sign-in link",
}
type Landing = { code: string } | { error: string }

/** How long this computer listens for its sign-in to come back, and tells the cloud so: mail can be slow, and people too. */
const BROWSER_WAIT_SECONDS = 60 * 60

/**
 * Sign in through the browser (rhobear-builds#330): the cloud starts Apple, Google, GitHub or an emailed link at
 * auth.rhobear.ai and lands the browser back on this computer's loopback port with a one-use code. Only this attempt
 * holds the start's secret, so only it can finish; the session it gets is a signed-in computer like a phone approval's.
 */
export function makeRhoBrowserOAuth(deps: Deps, kind: BrowserMethod): IntegrationOAuthMethodRegistration {
  return {
    integrationID: "rhobear",
    method: { id: Integration.MethodID.make(kind), type: "oauth", label: browserLabels[kind], form: kind === "email" ? [cloudField, emailField] : [cloudField] },
    authorize: (answer) => Effect.gen(function* () {
      const email = kind === "email" ? yield* Effect.try({ try: () => emailOf(answer), catch: (cause) => cause }) : undefined
      const url = yield* Effect.try({ try: () => cloudOf(answer), catch: (cause) => cause })
      const problem = yield* Effect.promise(() => deps.vault.available())
      if (problem) return yield* Effect.fail(new Error(vaultProblem(problem)))
      const landed = yield* Deferred.make<{ landing: Landing; response: import("node:http").ServerResponse }>()
      let handoff = ""
      const { port } = yield* OauthLoopback.listenLoopback({
        port: 0,
        closeConnections: true,
        handler: (request, response) => {
          const params = new URL(request.url ?? "/", "http://127.0.0.1").searchParams
          if (request.method !== "GET" || !request.url?.startsWith("/rho/callback?") || !handoff || params.get("handoff") !== handoff) {
            response.writeHead(400).end("This is not the RHOBEAR sign-in this computer started")
            return
          }
          const code = params.get("code")
          const landing: Landing = code ? { code } : { error: params.get("error") || "not_signed_in" }
          if (!Deferred.doneUnsafe(landed, Exit.succeed({ landing, response }))) response.writeHead(409).end("This sign-in already came back")
        },
      })
      const started = yield* Effect.tryPromise({
        try: () => startBrowserSignIn(url, { method: kind, port, label: deps.label, waits: BROWSER_WAIT_SECONDS, ...(email ? { email } : {}) }, deps.send),
        catch: (cause) => cause,
      })
      handoff = started.handoff
      // Closed, expired or given up: this port closes with it, so the cloud must stop sending the browser here.
      yield* Effect.addFinalizer(() =>
        Effect.sync(() => {
          if (!Deferred.isDoneUnsafe(landed)) void cancelBrowserSignIn(url, { handoff: started.handoff, secret: started.secret }, deps.send).catch(() => undefined)
        }),
      )
      return {
        mode: "auto" as const,
        // A minute longer than the cloud was told, so the cloud always ends it first.
        expiresAt: (deps.now ?? Date.now)() + (BROWSER_WAIT_SECONDS + 60) * 1000,
        url: started.url ?? url,
        instructions: email ? `Open the sign-in link we sent to ${email} on this computer.` : `Finish signing in with ${browserLabels[kind].replace("Continue with ", "")} in your browser.`,
        callback: Effect.gen(function* () {
          const { landing, response } = yield* Deferred.await(landed)
          const name = "RHOBEAR"
          const outcome = "error" in landing
            ? Effect.fail(new Error(`The sign-in did not finish (${landing.error})`))
            : Effect.tryPromise({
                try: async (signal) => {
                  const session = await finishBrowserSignIn(url, { handoff: started.handoff, code: landing.code, secret: started.secret }, deps.send)
                  return keepSession(deps, url, session.email ?? email ?? "", session.token, signal)
                },
                catch: (cause) => cause,
              })
          return yield* outcome.pipe(
            Effect.tap(() => OauthLoopback.answer(response, name)),
            Effect.tapError((error) => OauthLoopback.answer(response, name, error instanceof Error ? error.message : "Sign-in failed")),
            Effect.onInterrupt(() => Effect.sync(() => response.destroy())),
          )
        }),
      }
    }),
    revoke: (credential) => revokeCredential(deps, credential),
    // Signing out must end the cloud session; a failure keeps the marker and its secrets for retry.
    revokeRequired: true,
    persist: (credential, save) => persistMarker(deps, credential, save),
    retires: sameSession,
  }
}

/** The integration that holds a linked Claude organization (Anthropic linked billing). */
export const CLAUDE_LINK_INTEGRATION = "claude-link"
const claudeMethodID = Integration.MethodID.make("claude-link")

/**
 * Connect Claude account: the cloud starts Anthropic's approval for the signed-in RHOBEAR account, the browser shows
 * it, and this waits until the cloud sees the link. Removing the connection unlinks at Anthropic through the cloud.
 */
export function makeClaudeLinkOAuth(deps: Deps): IntegrationOAuthMethodRegistration {
  return {
    integrationID: CLAUDE_LINK_INTEGRATION,
    method: { id: claudeMethodID, type: "oauth", label: "Connect Claude account" },
    authorize: () => Effect.tryPromise({
      try: async () => {
        const session = await readCloudCredential(deps.vault, deps.home)
        if (!session) throw new Error("Sign in to RHOBEAR first: the Claude link belongs to your RHOBEAR account")
        if (!inferenceKeyReachesClaude(session, deps.home)) throw new Error(OLD_KEY)
        const url = await startClaudeLink(session.url, session.token, deps.send)
        const until = (deps.now ?? Date.now)() + 10 * 60_000
        return {
          mode: "auto" as const,
          url,
          expiresAt: until,
          instructions: "Approve OpenRho in your browser as an Admin or Billing member of your Claude organization. "
            + "Claude in OpenRho then bills to that organization at API rates, up to the monthly limit it sets for OpenRho.",
          callback: Effect.tryPromise({
            try: async (signal) => {
              await awaitClaudeLink(session.url, session.token, { send: deps.send, now: deps.now, sleep: deps.sleep, signal, until })
              return Credential.OAuth.make({ type: "oauth", methodID: claudeMethodID, access: VAULT_MARKER, refresh: VAULT_MARKER, expires: 0,
                metadata: { sessionId: session.sessionId, url: session.url, email: session.email } })
            },
            catch: (cause) => cause,
          }),
        }
      },
      catch: (cause) => cause,
    }),
    // Removing the connection must unlink at Anthropic through the cloud, on the RHOBEAR account that made the link.
    // Until the cloud confirms it the local connection stays, so the user can try again.
    revoke: (credential) => Effect.tryPromise({
      try: async () => {
        const session = await readCloudCredential(deps.vault, deps.home)
        const linkedTo = credential.metadata ?? {}
        const sameAccount = !!session && (typeof linkedTo.email === "string"
          ? linkedTo.email === session.email && linkedTo.url === session.url
          : linkedTo.sessionId === session.sessionId)
        if (!session || !sameAccount) {
          const who = typeof linkedTo.email === "string" ? ` (${linkedTo.email})` : ""
          throw new Error(`Sign in to the RHOBEAR account that connected Claude${who} to remove the link`)
        }
        await unlinkClaude(session.url, session.token, deps.send)
      },
      catch: (cause) => cause,
    }),
    revokeRequired: true,
  }
}

const OLD_KEY = "This computer's OpenRho key was made before Claude support, so it cannot reach a Claude account. "
  + "Sign out of RHOBEAR and sign in again to get a new key, then connect Claude."
