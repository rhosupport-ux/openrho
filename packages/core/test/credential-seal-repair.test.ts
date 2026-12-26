import { describe, expect, test } from "bun:test"
import { randomBytes } from "node:crypto"
import path from "node:path"
import { sql } from "drizzle-orm"
import { Effect, Exit, Layer, Logger } from "effect"
import { TestClock } from "effect/testing"
import { Bus } from "@openrho/core/bus"
import { Credential } from "@openrho/core/credential"
import { CredentialSeal } from "@openrho/core/credential/seal"
import { CredentialTable } from "@openrho/core/credential/sql"
import { Database } from "@openrho/core/database/database"
import { Integration } from "@openrho/core/integration"
import {
  systemVault,
  VaultUnavailable,
  type CredentialVault,
  type RunCommand,
} from "@openrho/core/rho/credential-vault"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { tmpdir } from "./fixture/tmpdir"
import { it } from "./lib/effect"

// What rho#196 left open: a key written while the key store was down stayed readable after the store answered, and
// the ways a sealed row meets a store that is locked, gone or wrong.
const google = Integration.ID.make("google")
const openai = Integration.ID.make("openai")
const methodID = Integration.MethodID.make("chatgpt")
const key = (value: string) => Credential.Key.make({ type: "key", key: value })
const oauth = (refresh: string) =>
  Credential.OAuth.make({ type: "oauth", methodID, access: "synthetic-access", refresh, expires: 1 })
const FAKE = "synthetic-provider-key-0001"
const LATE = "synthetic-provider-key-0002"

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
  body: Effect.Effect<A, E, Credential.Service | Database.Service | CredentialSeal.Service>,
) =>
  body.pipe(
    Effect.provide(
      Layer.fresh(
        AppNodeBuilder.build(LayerNode.group([Credential.node, Database.node, CredentialSeal.node]), [
          Database.node.replace(Database.configured({ path: path.join(directory, "openrho.db") })),
          ...(vault ? [CredentialSeal.node.replace(CredentialSeal.configured({ vault, home: directory }))] : []),
        ]),
      ),
    ),
    Effect.scoped,
  )

/** One start of the server with the integration registry, which is what removes a credential. */
const startIntegration = <A, E>(
  directory: string,
  vault: CredentialVault,
  body: Effect.Effect<A, E, Integration.Service | Credential.Service | Database.Service | CredentialSeal.Service>,
) =>
  body.pipe(
    Effect.provide(
      Layer.fresh(
        AppNodeBuilder.build(
          LayerNode.group([Integration.node, Credential.node, Database.node, CredentialSeal.node, Bus.node]),
          [
            Database.node.replace(Database.configured({ path: path.join(directory, "openrho.db") })),
            CredentialSeal.node.replace(CredentialSeal.configured({ vault, home: directory })),
          ],
        ),
      ),
    ),
    Effect.scoped,
  )

const rawText = Effect.gen(function* () {
  const database = yield* Database.Service
  const rows = yield* database.db
    .select({ value: sql<string>`CAST(value AS TEXT)` })
    .from(CredentialTable)
    .all()
  return rows.map((row) => row.value).join("\n")
}).pipe(Effect.orDie)

/** Waits in real time for a background move to finish; TestClock never advances a database write. */
const until = <R>(check: Effect.Effect<boolean, never, R>, timeoutMs = 3000) =>
  Effect.gen(function* () {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      if (yield* check) return
      yield* Effect.promise(() => new Promise((resolve) => setTimeout(resolve, 10)))
    }
    expect(yield* check).toBe(true)
  })

const temporary = Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-repair-"))).pipe(
  Effect.map((tmp) => tmp.path),
)

const register = (revoked: string[]) => (editor: Parameters<Parameters<Integration.Interface["transform"]>[0]>[0]) =>
  editor.method.update({
    integrationID: openai,
    method: { id: methodID, type: "oauth", label: "ChatGPT" },
    authorize: () => Effect.die("unused authorize"),
    revoke: (credential) => Effect.sync(() => void revoked.push(credential.refresh)),
  })

describe("CredentialSeal after the store answers", () => {
  it.effect("the first read after the store answers seals the rows written while it was down", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      const os = store()
      const sealedID = yield* start(
        directory,
        os.vault,
        Credential.Service.use((service) => service.create({ integrationID: google, value: key(FAKE) })),
      ).pipe(Effect.map((created) => created.id))
      os.state.broken = true
      const seen = yield* start(
        directory,
        os.vault,
        Effect.gen(function* () {
          const credentials = yield* Credential.Service
          yield* credentials.create({ integrationID: google, value: key(LATE) })
          // The keyring is unlocked while the server keeps running.
          os.state.broken = false
          yield* TestClock.adjust("61 seconds")
          // A normal read of the sealed key: the store answers and the key is in hand.
          const opened = yield* credentials.get(sealedID)
          expect(opened?.value).toEqual(key(FAKE))
          // The move runs behind the read: no Settings page is opened.
          yield* until(rawText.pipe(Effect.map((text) => !text.includes(LATE))))
          return yield* rawText
        }),
      )
      expect(seen).not.toContain(LATE)
      expect(seen).not.toContain(FAKE)
    }),
  )

  it.effect("the server's own retry seals a readable key a minute after the store answers, with nobody reading", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      const os = store()
      os.state.broken = true
      const seen = yield* start(
        directory,
        os.vault,
        Effect.gen(function* () {
          const credentials = yield* Credential.Service
          yield* credentials.create({ integrationID: google, value: key(LATE) })
          // Let the retry fiber register its sleep before the clock moves.
          yield* Effect.yieldNow
          // Nobody opens Settings or reads a credential: the store just answers again.
          os.state.broken = false
          yield* TestClock.adjust("61 seconds")
          yield* until(rawText.pipe(Effect.map((text) => !text.includes(LATE))))
          return yield* rawText
        }),
      )
      expect(seen).not.toContain(LATE)
    }),
  )

  it.effect("a sealed database whose key entry is gone gets no new key and is reported sealed and shut", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      const os = store()
      yield* start(
        directory,
        os.vault,
        Credential.Service.use((service) => service.create({ integrationID: google, value: key(FAKE) })),
      )
      os.entries.clear()
      const status = yield* start(directory, os.vault, CredentialSeal.Service.use((seal) => seal.status))
      // A new key cannot open the sealed rows: every saved provider key is gone from the person's view.
      expect(os.entries.size).toBe(0)
      expect(status).toEqual({ store: "system", reason: "other" })
    }),
  )
  it.effect("keys sealed before the store shut are reported as encrypted, with why they cannot be used", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      const os = store()
      yield* start(
        directory,
        os.vault,
        Credential.Service.use((service) => service.create({ integrationID: google, value: key(FAKE) })),
      )
      os.state.broken = true
      const status = yield* start(directory, os.vault, CredentialSeal.Service.use((seal) => seal.status))
      expect(status).toEqual({ store: "system", reason: "missing-tool" })
    }),
  )
})

describe("CredentialSeal and removal", () => {
  it.effect("a sealed API key, which has nothing to revoke, is removed while the key store is unavailable", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      const os = store()
      const id = yield* startIntegration(
        directory,
        os.vault,
        Credential.Service.use((service) => service.create({ integrationID: google, value: key(FAKE) })),
      ).pipe(Effect.map((created) => created.id))
      os.state.broken = true
      const exit = yield* startIntegration(
        directory,
        os.vault,
        Effect.gen(function* () {
          const integrations = yield* Integration.Service
          yield* integrations.connection.remove(id)
        }).pipe(Effect.scoped),
      ).pipe(Effect.exit)
      expect(Exit.isSuccess(exit)).toBe(true)
      const gone = yield* startIntegration(directory, os.vault, Credential.Service.use((service) => service.get(id)))
      expect(gone).toBeUndefined()
    }),
  )

  it.effect("a sealed sign-in a wrong key cannot open is still removed, with a warning that it was not ended", () =>
    Effect.gen(function* () {
      const directory = yield* temporary
      const os = store()
      const revoked: string[] = []
      const warnings: string[] = []
      const capture = Logger.make((options) => {
        const message = Array.isArray(options.message) ? options.message.map(String).join(" ") : String(options.message)
        warnings.push(message)
      })
      const id = yield* startIntegration(
        directory,
        os.vault,
        Credential.Service.use((service) =>
          service.create({ integrationID: openai, value: oauth("refresh-wrong") }),
        ),
      ).pipe(Effect.map((created) => created.id))
      // The key entry is replaced: a 32-byte key is there, but it is not the one that sealed this row.
      const account = [...os.entries.keys()][0]!
      os.entries.set(account, randomBytes(32).toString("base64url"))
      const exit = yield* startIntegration(
        directory,
        os.vault,
        Effect.gen(function* () {
          const integrations = yield* Integration.Service
          yield* integrations.transform(register(revoked))
          yield* integrations.connection.remove(id)
        }).pipe(Effect.scoped),
      ).pipe(Effect.provide(Logger.layer([capture])), Effect.exit)
      // A sign-in that can never be opened here would otherwise be impossible to remove; the warning says why.
      expect(Exit.isSuccess(exit)).toBe(true)
      expect(revoked).toEqual([])
      // The log is delivered on its own fiber: wait for it rather than looking once.
      yield* until(Effect.sync(() => warnings.some((line) => line.includes("not ended at the provider"))))
      const gone = yield* startIntegration(directory, os.vault, Credential.Service.use((service) => service.get(id)))
      expect(gone).toBeUndefined()
    }),
  )
})

test("a locked keyring that lists the entry is reported as locked, not other", async () => {
  const run: RunCommand = async (_command, args) => {
    // lookup is silent when the entry is locked; search lists it and says why the secret is missing.
    if (args[0] === "lookup") return { code: 1, stdout: "", stderr: "" }
    if (args[0] === "search")
      return {
        code: 0,
        stdout: "[/1]\nlabel = RHO cloud session\n",
        stderr: "secret-tool: Cannot get secret of a locked object\n",
      }
    return { code: 2, stdout: "", stderr: "" }
  }
  const vault = systemVault({ platform: "linux", run, home: "/tmp" })
  const error = await vault.probe("keys-0123456789abcdef").then(
    () => undefined,
    (cause: unknown) => cause,
  )
  expect(error).toBeInstanceOf(VaultUnavailable)
  expect((error as VaultUnavailable).reason).toBe("locked")
})
