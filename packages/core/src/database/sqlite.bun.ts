import { SQLiteError } from "bun:sqlite"
import { SqliteClient } from "@effect/sql-sqlite-bun"
import type { Layer } from "effect"
import type { SqlClient } from "effect/sql"
import { patiently } from "./open.js"

// Opening the database can only fail on a broken file, a lock held past busyTimeout, or files something holds for longer
// than open.ts waits; Database.layer treats all of them as fatal.
export const sqliteLayer = (config: SqliteClient.SqliteClientConfig): Layer.Layer<SqlClient.SqlClient> =>
  patiently(SqliteClient.layer(config), resultCode)

// bun:sqlite throws SQLiteError, whose errno is SQLite's extended result code.
export const resultCode = (cause: unknown) => (cause instanceof SQLiteError ? cause.errno : undefined)
