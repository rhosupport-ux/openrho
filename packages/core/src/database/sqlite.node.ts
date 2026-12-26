import { SqliteClient } from "@effect/sql-sqlite-node"
import { Layer, Option, Schema } from "effect"
import type { SqlClient } from "effect/sql"
import { patiently } from "./open.js"

// Opening the database can only fail on a broken file, a lock held past busyTimeout, or files something holds for longer
// than open.ts waits; Database.layer treats all of them as fatal.
export const sqliteLayer = (config: SqliteClient.SqliteClientConfig): Layer.Layer<SqlClient.SqlClient> =>
  patiently(SqliteClient.layer(config), resultCode)

// node:sqlite has no error class: SQLite failures are an Error marked ERR_SQLITE_ERROR that carries SQLite's extended
// result code in errcode.
const decodeDriverError = Schema.decodeUnknownOption(
  Schema.Struct({ code: Schema.Literal("ERR_SQLITE_ERROR"), errcode: Schema.Number }),
)

export const resultCode = (cause: unknown) =>
  decodeDriverError(cause).pipe(
    Option.map((error) => error.errcode),
    Option.getOrUndefined,
  )
