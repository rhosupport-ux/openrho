import { describe, expect } from "bun:test"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { eq, sql } from "drizzle-orm"
import { Effect, Layer, Schema } from "effect"
import { TestClock } from "effect/testing"
import { Credential } from "@openrho/core/credential"
import { CredentialSeal } from "@openrho/core/credential/seal"
import { EnvSecret } from "@openrho/core/env-secret"
import { EnvSecretTable } from "@openrho/core/env-secret/sql"
import { ProjectSchema } from "@openrho/core/project/schema"
import { CredentialTable } from "@openrho/core/credential/sql"
import { Database } from "@openrho/core/database/database"
import { Integration } from "@openrho/core/integration"
import { VaultUnavailable, type CredentialVault } from "@openrho/core/rho/credential-vault"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { CredentialLegacy } from "@openrho/schema/credential-legacy"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { tmpdir } from "./fixture/tmpdir"
import { it } from "./lib/effect"

const google = Integration.ID.make("google")
const key = (value: string) => Credential.Key.make({ type: "key", key: value })
const FAKE = "synthetic-provider-key-0001"

/** The operating system's store, in memory. `broken` makes every call fail the way a machine without one does. */
function store() {
  const entries = new Map<string, string>()
  const state = { entries, broken: false, sets: 0 }
  const use = <T>(run: () => T) => {
    if (state.broken) return Promise.reject(new VaultUnavailable("no credential store", "missing-tool"))
    return Promise.resolve(run())
  }
  const vault: CredentialVault = {
    available: async () => (state.broken ? "missing-tool" : null),
    set: (account, secret) =>
      use(() => {
        state.sets++
        entries.set(account, secret)
      }),
    get: (account) => use(() => entries.get(account) ?? null),
    probe: (account) => use(() => entries.get(account) ?? null),
    delete: (account) => use(() => void entries.delete(account)),
  }
  return { ...state, state, vault }
}

/** One start of the server over the database file: the layer is built, used and closed again. */
const start = <A, E>(
  directory: string,
  vault: CredentialVault | undefined,
  body: Effect.Effect<A, E, Credential.Service | Database.Service | CredentialSeal.Service | EnvSecret.Service>,
) =>
  body.pipe(
    Effect.provide(
      Layer.fresh(
        AppNodeBuilder.build(LayerNode.group([Credential.node, Database.node, CredentialSeal.node, EnvSecret.node]), [
          Database.node.replace(Database.configured({ path: path.join(directory, "openrho.db") })),
          ...(vault ? [CredentialSeal.node.replace(CredentialSeal.configured({ vault, home: directory }))] : []),
        ]),
      ),
    ),
    Effect.scoped,
  )

const raw = Effect.gen(function* () {
  const database = yield* Database.Service
  const rows = yield* database.db
    .select({ value: sql<string>`CAST(value AS TEXT)` })
    .from(CredentialTable)
    .all()
  return rows.map((row) => row.value).join("\n")
})

const bytes = (directory: string) =>
  Effect.promise(async () => {
    const read = (name: string) => readFile(path.join(directory, name)).catch(() => Buffer.alloc(0))
    return Buffer.concat([await read("openrho.db"), await read("openrho.db-wal")]).toString("latin1")
  })

const settled = Effect.gen(function* () {
  const seal = yield* CredentialSeal.Service
  yield* seal.moved
})

const temporary = Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-seal-"))).pipe(
  Effect.map((tmp) => tmp.path),
)

describe("CredentialSeal", () => {
  it.live("a saved key is not readable in the database and comes back after a restart", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      const os = store()
      const id = yield* start(
        directory,
        os.vault,
        Effect.gen(function* () {
          const credentials = yield* Credential.Service
          const created = yield* credentials.create({ integrationID: google, value: key(FAKE) })
          expect(created.value).toEqual(key(FAKE))
          expect(yield* raw).not.toContain(FAKE)
          expect(yield* (yield* CredentialSeal.Service).status).toEqual({ store: "system" })
          return created.id
        }),
      )
      expect(yield* bytes(directory)).not.toContain(FAKE)
      expect([...os.entries.values()].join()).not.toContain(FAKE)
      const again = yield* start(
        directory,
        os.vault,
        Credential.Service.use((service) => service.get(id)),
      )
      expect(again?.value).toEqual(key(FAKE))
    }),
  )

  it.live("an updated key and a refreshed sign-in are sealed too", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      yield* start(
        directory,
        store().vault,
        Effect.gen(function* () {
          const credentials = yield* Credential.Service
          const created = yield* credentials.create({ integrationID: google, value: key("synthetic-old") })
          yield* credentials.update(created.id, { value: key(FAKE) })
          expect((yield* credentials.get(created.id))?.value).toEqual(key(FAKE))
          const oauth = yield* credentials.create({
            integrationID: Integration.ID.make("openai"),
            value: Credential.OAuth.make({
              type: "oauth",
              methodID: Integration.MethodID.make("browser"),
              access: "synthetic-access",
              refresh: "synthetic-refresh",
              expires: 1,
            }),
          })
          yield* credentials.refresh(oauth.id, {
            stale: () => true,
            refresh: (current) => Effect.succeed({ ...current, access: "synthetic-access-2", expires: 0 }),
          })
          expect((yield* credentials.get(oauth.id))?.value).toMatchObject({ access: "synthetic-access-2" })
          const text = yield* raw
          for (const secret of [FAKE, "synthetic-access", "synthetic-refresh"]) expect(text).not.toContain(secret)
        }),
      )
    }),
  )

  it.live("keys from an earlier release move at the first start and leave no readable copy behind", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      const id = yield* start(
        directory,
        undefined,
        Credential.Service.use((service) => service.create({ integrationID: google, label: "Mine", value: key(FAKE) })),
      ).pipe(Effect.map((created) => created.id))
      expect(yield* bytes(directory)).toContain(FAKE)

      const os = store()
      yield* start(directory, os.vault, settled)
      expect(yield* bytes(directory)).not.toContain(FAKE)

      const moved = yield* start(
        directory,
        os.vault,
        Credential.Service.use((service) => service.get(id)),
      )
      expect(moved).toMatchObject({ label: "Mine", value: key(FAKE) })
      // One key protects every row, made once.
      expect(os.state.sets).toBe(1)
    }),
  )

  it.live("without a key store the key is kept as before and the status says why", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      const os = store()
      os.state.broken = true
      yield* start(
        directory,
        os.vault,
        Effect.gen(function* () {
          const credentials = yield* Credential.Service
          const created = yield* credentials.create({ integrationID: google, value: key(FAKE) })
          expect((yield* credentials.get(created.id))?.value).toEqual(key(FAKE))
          expect(yield* raw).toContain(FAKE)
          expect(yield* (yield* CredentialSeal.Service).status).toEqual({ store: "plain", reason: "missing-tool" })
        }),
      )
      // The store works at the next start: the key moves then.
      os.state.broken = false
      yield* start(directory, os.vault, settled)
      expect(yield* bytes(directory)).not.toContain(FAKE)
    }),
  )

  it.live("a sealed key the store cannot open is left alone, not lost and not shown as an empty key", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      const os = store()
      const id = yield* start(
        directory,
        os.vault,
        Credential.Service.use((service) => service.create({ integrationID: google, value: key(FAKE) })),
      ).pipe(Effect.map((created) => created.id))
      os.state.broken = true
      yield* start(
        directory,
        os.vault,
        Effect.gen(function* () {
          const credentials = yield* Credential.Service
          expect(yield* credentials.get(id)).toBeUndefined()
          expect(yield* credentials.all()).toEqual([])
          yield* credentials.update(id, { label: "Renamed" })
        }),
      )
      os.state.broken = false
      const back = yield* start(
        directory,
        os.vault,
        Credential.Service.use((service) => service.get(id)),
      )
      expect(back).toMatchObject({ label: "Renamed", value: key(FAKE) })
    }),
  )

  it.live("a sealed value copied onto another credential does not open", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      yield* start(
        directory,
        store().vault,
        Effect.gen(function* () {
          const credentials = yield* Credential.Service
          const database = yield* Database.Service
          const one = yield* credentials.create({ integrationID: google, value: key(FAKE) })
          const two = yield* credentials.create({ integrationID: google, value: key("synthetic-other") })
          const row = yield* database.db.select().from(CredentialTable).where(eq(CredentialTable.id, one.id)).get()
          yield* database.db
            .update(CredentialTable)
            .set({ value: row!.value })
            .where(eq(CredentialTable.id, two.id))
            .run()
          expect(yield* credentials.get(two.id)).toBeUndefined()
        }),
      )
    }),
  )

  it.live("an earlier release reads a sealed row as an empty key instead of crashing", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      const id = yield* start(
        directory,
        store().vault,
        Credential.Service.use((service) => service.create({ integrationID: google, value: key(FAKE) })),
      ).pipe(Effect.map((created) => created.id))
      yield* start(
        directory,
        undefined,
        Effect.gen(function* () {
          const database = yield* Database.Service
          const row = yield* database.db.select().from(CredentialTable).where(eq(CredentialTable.id, id)).get()
          expect(Schema.decodeUnknownSync(CredentialLegacy.Value)(row!.value)).toEqual(key(""))
        }),
      )
    }),
  )
})

describe("environment secrets", () => {
  const project = ProjectSchema.ID.make("project-seal")
  const SECRET = "synthetic-env-secret-0001"
  const save = (value: string) =>
    EnvSecret.Service.use((secrets) => secrets.set({ name: EnvSecret.Name.make("MY_TOKEN"), scope: "global", value }))
  const resolve = EnvSecret.Service.use((secrets) => secrets.resolve(project))
  const stored = Effect.gen(function* () {
    const database = yield* Database.Service
    return (yield* database.db.select().from(EnvSecretTable).all()).map((row) => row.value).join("\n")
  })

  it.live("are sealed, survive a rotation and a restart", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      const os = store()
      yield* start(
        directory,
        os.vault,
        Effect.gen(function* () {
          yield* save("synthetic-env-first")
          yield* save(SECRET)
          expect(yield* resolve).toEqual({ MY_TOKEN: SECRET })
          const text = yield* stored
          expect(text).not.toContain(SECRET)
          expect(text).not.toContain("synthetic-env-first")
          // The value it replaced stays scrubbed from output.
          const redactor = yield* EnvSecret.Service.use((secrets) => secrets.redactor(project))
          expect(redactor.text(`${SECRET} synthetic-env-first`)).not.toContain("synthetic-env")
        }),
      )
      expect(yield* bytes(directory)).not.toContain(SECRET)
      expect(yield* start(directory, os.vault, resolve)).toEqual({ MY_TOKEN: SECRET })
    }),
  )

  it.live("from an earlier release move at the first start", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      yield* start(directory, undefined, save(SECRET))
      expect(yield* bytes(directory)).toContain(SECRET)
      const os = store()
      yield* start(directory, os.vault, settled)
      expect(yield* bytes(directory)).not.toContain(SECRET)
      expect(yield* start(directory, os.vault, resolve)).toEqual({ MY_TOKEN: SECRET })
    }),
  )

  it.effect("one that opens later is still scrubbed from output", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      const os = store()
      yield* start(directory, os.vault, save(SECRET))
      os.state.broken = true
      yield* start(
        directory,
        os.vault,
        Effect.gen(function* () {
          const secrets = yield* EnvSecret.Service
          expect(yield* resolve).toEqual({})
          expect((yield* secrets.redactor(project)).text(SECRET)).toBe(SECRET)
          os.state.broken = false
          yield* TestClock.adjust("61 seconds")
          expect(yield* resolve).toEqual({ MY_TOKEN: SECRET })
          expect((yield* secrets.redactor(project)).text(SECRET)).not.toContain(SECRET)
        }),
      )
    }),
  )

  it.live("a value pasted twice is still found, and a lost key entry is never replaced over sealed secrets", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      const os = store()
      const paste = EnvSecret.Service.use((secrets) =>
        secrets.set({ name: EnvSecret.Name.make("MY_TOKEN"), scope: "global", value: SECRET, unique: true }),
      )
      yield* start(
        directory,
        os.vault,
        Effect.gen(function* () {
          expect((yield* paste).name).toBe((yield* paste).name)
          expect(yield* EnvSecret.Service.use((secrets) => secrets.list())).toHaveLength(1)
        }),
      )
      os.entries.clear()
      yield* start(
        directory,
        os.vault,
        Effect.gen(function* () {
          yield* settled
          expect(yield* resolve).toEqual({})
          expect(yield* (yield* CredentialSeal.Service).status).toEqual({ store: "system", reason: "other" })
        }),
      )
      expect(os.entries.size).toBe(0)
    }),
  )
})
