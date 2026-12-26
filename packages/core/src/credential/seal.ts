export * as CredentialSeal from "./seal.js"

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto"
import { and, eq, sql } from "drizzle-orm"
import { Clock, Context, Effect, Fiber, Layer, Schema, Semaphore } from "effect"
import type { Credential } from "@openrho/schema/credential"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { EffectFlock } from "@openrho/util/effect-flock"
import { Database } from "../database/database.js"
import { VaultUnavailable, type CredentialVault, type VaultReason } from "../rho/credential-vault.js"
import { EnvSecretTable } from "../env-secret/sql.js"
import { CredentialTable } from "./sql.js"

/**
 * Provider keys, sign-ins and environment secrets (also a key pasted into a chat) are encrypted in the database
 * (AES-256-GCM) with one random key that lives in the operating system's key store: DPAPI, the Keychain or libsecret, through rho/credential-vault. A machine without a usable store
 * keeps them readable, as releases before 2.5.8 did, and `status` says so for Settings to show.
 */
export type Status = Credential.Store

export interface Interface {
  /** Where the secrets are kept on this machine right now. */
  readonly status: Effect.Effect<Status>
  /** The value to write to the row: sealed, or as given when there is no key store. */
  readonly seal: (id: Credential.ID, value: Credential.Value) => Effect.Effect<Credential.Value>
  /** The stored value in the clear, or undefined when it is sealed and cannot be opened now. */
  readonly open: (id: Credential.ID, stored: unknown) => Effect.Effect<unknown>
  /** The row is a sealed sign-in and its key cannot be got now: deleting it would leave it valid at the provider. */
  readonly locked: (stored: unknown) => Effect.Effect<boolean>
  /** The row is a sealed sign-in: it must be ended at the provider before its row goes. */
  readonly signIn: (stored: unknown) => boolean
  /** The same for a plain text column; `id` names the row the text belongs to. */
  readonly sealText: (id: string, text: string) => Effect.Effect<string>
  readonly openText: (id: string, stored: string) => Effect.Effect<string | undefined>
  /** Done once the readable rows of an earlier release have been sealed, or could not be. */
  readonly moved: Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/CredentialSeal") {}

// A sealed row is still a valid key credential, so an earlier release opening this database finds an empty key and
// asks for a new one instead of failing to read its credentials at all.
const Sealed = Schema.Struct({
  type: Schema.Literal("key"),
  key: Schema.Literal(""),
  sealed: Schema.Struct({ v: Schema.Literal(1), iv: Schema.String, data: Schema.String }),
  // Kept outside the ciphertext: removing a sign-in that cannot be opened must not delete it unrevoked, and a key
  // has nothing to revoke. An earlier release ignores the field and still reads the row as an empty key.
  signIn: Schema.optional(Schema.Literal(true)),
})
const isSealed = Schema.is(Sealed)
const isSignIn = (stored: unknown) => isSealed(stored) && stored.signIn === true
const TAG = 16
// A store that failed (locked, not started yet) is asked again after this long, not on every read.
const RETRY = 60_000

// A sealed text column starts with this.
const TEXT = "openrho-sealed:v1:"

function encrypt(key: Buffer, id: string, text: string) {
  const iv = randomBytes(12)
  const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(id))
  const data = Buffer.concat([cipher.update(text, "utf8"), cipher.final(), cipher.getAuthTag()])
  return { iv: iv.toString("base64"), data: data.toString("base64") }
}

function decrypt(key: Buffer, id: string, sealed: { readonly iv: string; readonly data: string }) {
  const data = Buffer.from(sealed.data, "base64")
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(sealed.iv, "base64"))
    .setAAD(Buffer.from(id))
    .setAuthTag(data.subarray(-TAG))
  return Buffer.concat([decipher.update(data.subarray(0, -TAG)), decipher.final()]).toString("utf8")
}

function encryptValue(key: Buffer, id: string, value: Credential.Value): typeof Sealed.Type {
  return {
    type: "key",
    key: "",
    sealed: { v: 1, ...encrypt(key, id, JSON.stringify(value)) },
    ...(value.type === "oauth" ? { signIn: true as const } : {}),
  }
}

function encryptText(key: Buffer, id: string, text: string) {
  const sealed = encrypt(key, id, text)
  return `${TEXT}${sealed.iv}:${sealed.data}`
}

/** What a sealed environment secret is bound to: its place and name, which stay when its value is replaced. */
export const envSecretID = (scopeKey: string, name: string) => `env:${scopeKey}:${name}`

/** Tests, embedders and runtimes with their own storage: the operating system's store is never touched. */
const plain = Layer.succeed(
  Service,
  Service.of({
    status: Effect.succeed({ store: "plain", reason: "off" }),
    seal: (_, value) => Effect.succeed(value),
    open: (_, stored) => Effect.succeed(isSealed(stored) ? undefined : stored),
    locked: (stored) => Effect.succeed(isSignIn(stored)),
    signIn: isSignIn,
    sealText: (_, text) => Effect.succeed(text),
    openText: (_, stored) => Effect.succeed(stored.startsWith(TEXT) ? undefined : stored),
    moved: Effect.void,
  }),
)

const system = (options: { readonly vault: CredentialVault; readonly home: string }) =>
  Layer.effect(
    Service,
    Effect.gen(function* () {
      const db = (yield* Database.Service).db
      const flock = yield* EffectFlock.Service
      // One entry per Rho home, so two homes of one user never replace each other's key.
      const account = `keys-${createHash("sha256").update(options.home).digest("hex").slice(0, 16)}`
      const scope = yield* Effect.scope
      const state: {
        key?: Buffer
        failed?: { reason: VaultReason; at: number }
        /** Rows may still hold a key in the clear: Settings must not say they are encrypted. */
        readable: boolean
        /** Every row is sealed and the old bytes are gone from the write-ahead log. */
        clean: boolean
        /** A load just answered after a failure: the rows written meanwhile are sealed behind the read that saw it. */
        regained: boolean
        tried?: number
      } = { readable: true, clean: false, regained: false }

      const kinds = Effect.gen(function* () {
        const keys = yield* db.select({ value: CredentialTable.value }).from(CredentialTable).all()
        const secrets = yield* db.select({ value: EnvSecretTable.value }).from(EnvSecretTable).all()
        return [...keys.map((row) => isSealed(row.value)), ...secrets.map((row) => row.value.startsWith(TEXT))]
      }).pipe(Effect.orDie)
      const load = Effect.gen(function* () {
        const found = yield* Effect.tryPromise({
          try: () => options.vault.probe(account),
          catch: (error): VaultReason => (error instanceof VaultUnavailable ? error.reason : "other"),
        })
        if (found) {
          const kept = Buffer.from(found, "base64url")
          // An entry that is not our key (cut short, written by something else) is left as it is, never replaced.
          if (kept.length !== 32) return yield* Effect.fail<VaultReason>("other")
          return kept
        }
        // A sealed database whose key entry is gone can never be opened by a new key: never mint one over it.
        if ((yield* kinds).includes(true)) return yield* Effect.fail<VaultReason>("other")
        const made = randomBytes(32)
        yield* Effect.tryPromise({
          try: () => options.vault.set(account, made.toString("base64url")),
          catch: (error): VaultReason => (error instanceof VaultUnavailable ? error.reason : "other"),
        })
        return made
      }).pipe(
        // Two processes starting together must not each make a key.
        flock.withLock(`credential-key:${account}`),
        Effect.mapError((error): VaultReason => (typeof error === "string" ? error : "other")),
      )
      const gate = yield* Semaphore.make(1)
      const key = (force = false) =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis
          if (state.key || (!force && state.failed && now - state.failed.at < RETRY)) return state.key
          return yield* load.pipe(
            Effect.map((loaded) => {
              // The store has just come up: the rows written while it was down are sealed now, not a minute later.
              if (state.failed) {
                state.tried = undefined
                state.regained = true
              }
              state.failed = undefined
              state.key = loaded
              return loaded
            }),
            Effect.catch((reason) =>
              Effect.gen(function* () {
                const known = state.failed?.reason
                state.failed = { reason, at: now }
                // Said once per reason: the minute retry would otherwise write it for ever.
                if (known !== reason)
                  yield* Effect.logWarning("no key store: provider keys cannot be protected on this machine", {
                    reason,
                  })
                return undefined
              }),
            ),
          )
        }).pipe(gate.withPermits(1), Effect.uninterruptible)

      /** Seals the readable rows and empties the log of their old bytes. False when something is left to do. */
      const tidy = (force = false) =>
        Effect.gen(function* () {
          const rows = yield* db
            .select({
              id: CredentialTable.id,
              value: CredentialTable.value,
              text: sql<string>`CAST(${CredentialTable.value} AS TEXT)`,
            })
            .from(CredentialTable)
            .all()
          const texts = yield* db.select().from(EnvSecretTable).all()
          const readable = rows.filter((row) => !isSealed(row.value))
          const secrets = texts.filter((row) => !row.value.startsWith(TEXT))

          if (readable.length + secrets.length > 0) {
            state.readable = true
            const secret = yield* key(force)
            if (!secret) return false
            // SQLite otherwise leaves the old bytes in the page it rewrites, and in the write-ahead log.
            yield* db.run("PRAGMA secure_delete = ON")
            yield* Effect.forEach(readable, (row) =>
              db
                .update(CredentialTable)
                .set({ value: encryptValue(secret, row.id, row.value) })
                // A row changed since it was read (a token refresh, another process) keeps its newer value.
                .where(and(eq(CredentialTable.id, row.id), sql`CAST(${CredentialTable.value} AS TEXT) = ${row.text}`))
                .run(),
            )
            yield* Effect.forEach(secrets, (row) =>
              db
                .update(EnvSecretTable)
                .set({ value: encryptText(secret, envSecretID(row.scope_key, row.name), row.value) })
                .where(and(eq(EnvSecretTable.id, row.id), eq(EnvSecretTable.value, row.value)))
                .run(),
            )
            yield* Effect.logInfo("saved keys and secrets sealed with the system key store", {
              keys: readable.length,
              secrets: secrets.length,
            })
          }
          state.readable = false
          if (rows.length + texts.length === 0) return true

          // Every start, also with nothing to move: an earlier try may have left old bytes in the log.
          const [log] = yield* db.all<{ busy: number }>(sql`PRAGMA wal_checkpoint(TRUNCATE)`)
          if (!log?.busy) return true
          yield* Effect.logWarning(
            "another reader holds the database: old key bytes stay in its log until the next try",
          )
          return false
        }).pipe(
          Effect.catchCause((cause) =>
            Effect.logError("provider keys were not moved", { cause }).pipe(Effect.as(false)),
          ),
        )
      const tidying = yield* Semaphore.make(1)
      /** Seals the readable rows. `force` is the minute retry's own: a read's attempt must not postpone it. */
      const settle = (force = false) =>
        Effect.gen(function* () {
          if (state.clean) return
          const now = yield* Clock.currentTimeMillis
          if (!force && state.tried !== undefined && now - state.tried < RETRY) return
          state.tried = now
          state.clean = yield* tidy(force)
        }).pipe(tidying.withPermits(1), Effect.uninterruptible)
      // The store answering is enough: the move starts behind the read that saw it and never holds the read up.
      const obtain = Effect.gen(function* () {
        const secret = yield* key()
        if (secret && state.regained) {
          state.regained = false
          if (state.readable) yield* settle().pipe(Effect.forkIn(scope))
        }
        return secret
      })
      const moving = yield* settle().pipe(Effect.forkScoped)
      /** A row's value: sealed, or as given and noted as readable while the store is shut. */
      const guard = <T>(value: T, sealed: (secret: Buffer) => T) =>
        Effect.gen(function* () {
          const secret = yield* obtain
          if (!secret) {
            // This one goes in readable: it is sealed with the rest once the store answers.
            state.readable = true
            state.clean = false
            return value
          }
          yield* settle()
          return sealed(secret)
        })
      const unseal = (id: string, sealed: { readonly iv: string; readonly data: string }) =>
        Effect.gen(function* () {
          const secret = yield* obtain
          if (!secret) return undefined
          return yield* Effect.try(() => decrypt(secret, id, sealed)).pipe(
            Effect.catch(() =>
              Effect.logWarning("a saved key or secret could not be opened", { id }).pipe(Effect.as(undefined)),
            ),
          )
        })
      // The screen promises that keys saved while the store was down are encrypted a minute after it answers, even
      // when nobody opens Settings: retry on our own while something is left to do (a readable row, or old bytes in a
      // log another reader held), until the layer closes.
      yield* Effect.sleep(RETRY).pipe(Effect.andThen(settle(true)), Effect.forever, Effect.forkIn(scope))

      return Service.of({
        status: Effect.gen(function* () {
          const found = yield* obtain
          yield* settle()
          if (found && !state.readable) return { store: "system" } satisfies Status
          const reason = state.failed?.reason ?? "other"
          // Sealed is not readable: with the store shut every key is still encrypted, it only cannot be used.
          const rows = found ? [] : yield* kinds
          if (rows.length > 0 && !rows.includes(false)) return { store: "system", reason } satisfies Status
          return { store: "plain", reason } satisfies Status
        }),
        seal: (id, value) => guard<Credential.Value>(value, (secret) => encryptValue(secret, id, value)),
        locked: (stored) => (isSignIn(stored) ? obtain.pipe(Effect.map((secret) => !secret)) : Effect.succeed(false)),
        signIn: isSignIn,
        open: (id, stored) =>
          isSealed(stored)
            ? unseal(id, stored.sealed).pipe(
                Effect.map((text): unknown => (text === undefined ? undefined : JSON.parse(text))),
              )
            : Effect.succeed(stored),
        sealText: (id, text) => guard(text, (secret) => encryptText(secret, id, text)),
        openText: (id, stored) => {
          if (!stored.startsWith(TEXT)) return Effect.succeed(stored)
          const [iv = "", data = ""] = stored.slice(TEXT.length).split(":")
          return unseal(id, { iv, data })
        },
        moved: Fiber.await(moving).pipe(Effect.asVoid),
      })
    }),
  )

export const configured = (options: { readonly vault: CredentialVault; readonly home: string }) =>
  makeGlobalNode({ service: Service, layer: system(options), deps: [Database.node, EffectFlock.node] })

export const node = makeGlobalNode({ service: Service, layer: plain, deps: [] })
