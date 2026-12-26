import { describe, expect } from "bun:test"
import { randomBytes } from "node:crypto"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { Database as SQLite } from "bun:sqlite"
import { sql } from "drizzle-orm"
import { Effect, Exit, Layer } from "effect"
import { TestClock } from "effect/testing"
import { Bus } from "@openrho/core/bus"
import { Credential } from "@openrho/core/credential"
import { CredentialSeal } from "@openrho/core/credential/seal"
import { CredentialTable } from "@openrho/core/credential/sql"
import { Database } from "@openrho/core/database/database"
import { Integration } from "@openrho/core/integration"
import { VaultUnavailable, type CredentialVault } from "@openrho/core/rho/credential-vault"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { tmpdir } from "./fixture/tmpdir"
import { it } from "./lib/effect"

// What the first reader of this change broke, kept as tests.
const google = Integration.ID.make("google")
const openai = Integration.ID.make("openai")
const methodID = Integration.MethodID.make("chatgpt")
const key = (value: string) => Credential.Key.make({ type: "key", key: value })
const FAKE = "synthetic-provider-key-0001"
const LATER = "synthetic-new-key-0002"

/** The operating system's store, in memory. `broken` makes every call fail the way a machine without one does. */
function store() {
  const entries = new Map<string, string>()
  const state = { broken: false }
  const use = <T>(run: () => T) => {
    if (state.broken) return Promise.reject(new VaultUnavailable("no credential store", "missing-tool"))
    return Promise.resolve(run())
  }
  const vault: CredentialVault = {
    available: async () => (state.broken ? "missing-tool" : null),
    set: (account, secret) => use(() => void entries.set(account, secret)),
    get: (account) => use(() => entries.get(account) ?? null),
    probe: (account) => use(() => entries.get(account) ?? null),
    delete: (account) => use(() => void entries.delete(account)),
  }
  return { state, vault, entries }
}

/** One start of the server over the database file: the layer is built, used and closed again. */
const start = <A, E>(
  directory: string,
  vault: CredentialVault | undefined,
  body: Effect.Effect<A, E, Integration.Service | Credential.Service | Database.Service | CredentialSeal.Service>,
) =>
  body.pipe(
    Effect.provide(
      Layer.fresh(
        AppNodeBuilder.build(
          LayerNode.group([Integration.node, Credential.node, Database.node, CredentialSeal.node, Bus.node]),
          [
            Database.node.replace(Database.configured({ path: path.join(directory, "openrho.db") })),
            ...(vault ? [CredentialSeal.node.replace(CredentialSeal.configured({ vault, home: directory }))] : []),
          ],
        ),
      ),
    ),
    Effect.scoped,
  )

const rows = Effect.gen(function* () {
  const database = yield* Database.Service
  const found = yield* database.db
    .select({ value: sql<string>`CAST(value AS TEXT)` })
    .from(CredentialTable)
    .all()
  return found.map((row) => row.value).join("\n")
})

const bytes = (directory: string) =>
  Effect.promise(async () => {
    const read = (name: string) => readFile(path.join(directory, name)).catch(() => Buffer.alloc(0))
    return Buffer.concat([await read("openrho.db"), await read("openrho.db-wal")]).toString("latin1")
  })

const temporary = Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-seal-faults-"))).pipe(
  Effect.map((tmp) => tmp.path),
)

/** An earlier release wrote this row in the clear. */
const readableBefore = (directory: string) =>
  start(
    directory,
    undefined,
    Credential.Service.use((service) => service.create({ integrationID: google, value: key(FAKE) })),
  )

const oauth = (refresh: string) =>
  Credential.OAuth.make({ type: "oauth", methodID, access: "synthetic-access", refresh, expires: 1 })

const register = (revoked: string[]) => (editor: Parameters<Parameters<Integration.Interface["transform"]>[0]>[0]) =>
  editor.method.update({
    integrationID: openai,
    method: { id: methodID, type: "oauth", label: "ChatGPT" },
    authorize: () => Effect.die("unused authorize"),
    revoke: (credential) => Effect.sync(() => void revoked.push(credential.refresh)),
  })

describe("CredentialSeal when something is wrong", () => {
  it.effect("a key that was readable while the store was down is sealed once it answers", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      yield* readableBefore(directory)
      const os = store()
      os.state.broken = true
      const observed = yield* start(
        directory,
        os.vault,
        Effect.gen(function* () {
          const seal = yield* CredentialSeal.Service
          const credentials = yield* Credential.Service
          yield* seal.moved
          yield* credentials.create({ integrationID: google, value: key(LATER) })
          expect(yield* seal.status).toEqual({ store: "plain", reason: "missing-tool" })
          // A keyring unlocked after login.
          os.state.broken = false
          yield* TestClock.adjust("61 seconds")
          expect(yield* seal.status).toEqual({ store: "system" })
          return yield* rows
        }),
      )
      expect(observed).not.toContain(FAKE)
      expect(observed).not.toContain(LATER)
    }),
  )

  it.effect(
    "old bytes another reader kept in the log are cleared by the running server once it lets go",
    () =>
      Effect.gen(function* () {
        const directory = yield* temporary
        yield* readableBefore(directory)
        const os = store()
        // A backup tool holds a snapshot while the server starts.
        const reader = new SQLite(path.join(directory, "openrho.db"))
        reader.exec("BEGIN")
        reader.query("SELECT * FROM credential").all()
        const left = yield* start(
          directory,
          os.vault,
          Effect.gen(function* () {
            const seal = yield* CredentialSeal.Service
            yield* seal.moved
            reader.exec("ROLLBACK")
            reader.close()
            yield* TestClock.adjust("61 seconds")
            yield* seal.status
            return yield* bytes(directory)
          }),
        )
        expect(left).not.toContain(FAKE)
      }),
    20000,
  )

  it.effect("a key store entry that is not a 32-byte key is neither used nor replaced", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      const short = randomBytes(16).toString("base64url")
      const os = store()
      const vault: CredentialVault = { ...os.vault, probe: async () => short }
      yield* start(
        directory,
        vault,
        Effect.gen(function* () {
          const credentials = yield* Credential.Service
          const seal = yield* CredentialSeal.Service
          const created = yield* credentials.create({ integrationID: google, value: key(FAKE) })
          expect(created.value).toEqual(key(FAKE))
          expect(yield* seal.status).toEqual({ store: "plain", reason: "other" })
        }),
      )
      expect(os.entries.size).toBe(0)
    }),
  )

  it.effect("a sign-in that cannot be opened now is not deleted unrevoked", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      const os = store()
      const revoked: string[] = []
      const id = yield* start(
        directory,
        os.vault,
        Credential.Service.use((service) =>
          service.create({ integrationID: openai, value: oauth("refresh-locked") }),
        ).pipe(Effect.map((created) => created.id)),
      )
      const remove = Effect.gen(function* () {
        const integrations = yield* Integration.Service
        yield* integrations.transform(register(revoked))
        yield* integrations.connection.remove(id)
      }).pipe(Effect.scoped)

      os.state.broken = true
      const refused = yield* start(directory, os.vault, remove).pipe(Effect.exit)
      expect(Exit.isFailure(refused)).toBe(true)
      expect(revoked).toEqual([])

      os.state.broken = false
      yield* start(directory, os.vault, remove)
      expect(revoked).toEqual(["refresh-locked"])
    }),
  )
})
