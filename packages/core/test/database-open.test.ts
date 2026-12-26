import { expect, test } from "bun:test"
import { SqliteClient } from "@effect/sql-sqlite-bun"
import { patiently } from "@openrho/core/database/open"
import { Effect, Exit, Layer } from "effect"
import { SqlClient } from "effect/sql"
import { ConnectionError, SqlError } from "effect/sql/SqlError"

/** A driver whose first `times` opens fail with SQLite's `code`; it also counts the connections left open. */
function driver(code: number, times: number) {
  const seen = { opens: 0, open: 0 }
  const layer = Layer.unwrap(
    Effect.gen(function* () {
      seen.opens++
      yield* Effect.acquireRelease(
        Effect.sync(() => seen.open++),
        () => Effect.sync(() => seen.open--),
      )
      if (seen.opens <= times)
        return yield* new SqlError({
          reason: new ConnectionError({ cause: { errno: code }, message: "Failed to configure database" }),
        })

      return SqliteClient.layer({ filename: ":memory:" })
    }),
  )

  return { seen, layer }
}

const code = (cause: unknown) => (cause as { errno?: number }).errno

const read = (layer: Layer.Layer<SqlClient.SqlClient>) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient

    return yield* sql`select 7 as n`
  }).pipe(Effect.provide(layer), Effect.scoped, Effect.runPromiseExit)

// SQLITE_IOERR_SHMOPEN: what the engine of an update got while something still held the old engine's -shm file.
test("waits for files something still holds, and leaves no half-open connection behind", async () => {
  const held = driver(10 | (18 << 8), 3)

  expect(await read(patiently(held.layer, code, "win32"))).toEqual(Exit.succeed([{ n: 7 }]))
  expect(held.seen).toEqual({ opens: 4, open: 0 })
})

test("waits for a file Windows is still deleting, and elsewhere says at once that it cannot be opened", async () => {
  const windows = driver(14, 2)
  expect(Exit.isSuccess(await read(patiently(windows.layer, code, "win32")))).toBe(true)
  expect(windows.seen.opens).toBe(3)

  const linux = driver(14, 2)
  expect(Exit.isFailure(await read(patiently(linux.layer, code, "linux")))).toBe(true)
  expect(linux.seen).toEqual({ opens: 1, open: 0 })
})

test("does not wait for a damaged file", async () => {
  const damaged = driver(26, 1)

  expect(Exit.isFailure(await read(patiently(damaged.layer, code, "win32")))).toBe(true)
  expect(damaged.seen.opens).toBe(1)
})
