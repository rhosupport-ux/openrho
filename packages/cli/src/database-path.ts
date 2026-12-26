import { existsSync } from "node:fs"
import path from "node:path"
import { oldDatabase } from "@openrho/util/legacy-name"
import { OPENRHO_CHANNEL } from "./version"

export function databasePath(data: string) {
  const filename =
    process.env.OPENRHO_DB ??
    (["latest", "dev", "beta", "next", "prod"].includes(OPENRHO_CHANNEL) ||
    process.env.OPENRHO_DISABLE_CHANNEL_DB === "1" ||
    process.env.OPENRHO_DISABLE_CHANNEL_DB === "true"
      ? "openrho.db"
      : `openrho-${OPENRHO_CHANNEL.replace(/[^a-zA-Z0-9._-]/g, "-")}.db`)
  if (filename === ":memory:") return filename
  const file = path.resolve(data, filename)
  const earlier = oldDatabase(file)

  // An earlier release's database is used where it is: nothing to copy, and going back still finds it.
  return earlier && !existsSync(file) && existsSync(earlier) ? earlier : file
}
