import { Duration, Effect, Exit, Layer, Schedule, Scope } from "effect"
import type { SqlClient } from "effect/sql"
import type { SqlError } from "effect/sql/SqlError"

const EVERY = Duration.millis(100)
const TRIES = 200

/**
 * Opens the database, and waits up to 20 seconds while something else still holds its files.
 *
 * On Windows the files next to the database stay mapped for a moment after the engine that used them is gone (a virus
 * scanner reads them, Windows cleans up). The next engine then gets SQLITE_IOERR or SQLITE_CANTOPEN, not SQLITE_BUSY, so
 * the driver's own busy wait does not help. After an update the app met this on every one of its starts within two
 * seconds and gave up.
 */
export const patiently = <R>(
  layer: Layer.Layer<SqlClient.SqlClient, SqlError, R>,
  resultCode: (cause: unknown) => number | undefined,
  platform: NodeJS.Platform = process.platform,
): Layer.Layer<SqlClient.SqlClient, never, R> =>
  Layer.effectContext(
    Effect.gen(function* () {
      const scope = yield* Effect.scope
      let said = false

      // An extended result code keeps its primary code in the low byte.
      const held = (error: SqlError) => {
        const code = resultCode(error.reason.cause)

        if (code === undefined) return false

        // Elsewhere a file that cannot be opened is a wrong path or a missing right, which no waiting cures.
        return (code & 0xff) === 10 || ((code & 0xff) === 14 && platform === "win32")
      }

      const once = Effect.gen(function* () {
        const own = yield* Scope.fork(scope)

        return yield* Layer.buildWithScope(layer, own).pipe(
          Effect.onError((cause) => Scope.close(own, Exit.failCause(cause))),
        )
      })

      return yield* once.pipe(
        Effect.tapError((error) => {
          if (said || !held(error)) return Effect.void

          said = true

          return Effect.logWarning("the database files are still held, waiting for them", {
            code: resultCode(error.reason.cause),
          })
        }),
        Effect.retry({ while: held, schedule: Schedule.spaced(EVERY), times: TRIES }),
        Effect.orDie,
      )
    }),
  )
