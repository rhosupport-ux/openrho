import { copyFileSync, existsSync, rmSync } from "node:fs"
import path from "node:path"
import { sql } from "drizzle-orm"

import { earlierName, oldStatePrefix } from "../../shared/legacy-name"
import type { Database } from "./database"

/** Once: a settings file under its earlier name becomes ours by copy. The earlier file stays. */
export function carrySettingsFile(file: string, prefix: string) {
  const earlier = earlierName(path.basename(file), prefix)

  if (!earlier || existsSync(file)) return
  const from = path.join(path.dirname(file), earlier)

  if (existsSync(from)) copyFileSync(from, file)
}

// How long the earlier rows stay as a way back. After that they go: what a person deletes must not live on in them.
export const KEPT_FOR_MS = 14 * 24 * 60 * 60 * 1000

/** Once: saved state under earlier names is copied to ours. The earlier rows stay for two weeks, then are deleted. */
export function carryState(db: Database, prefix: string, now = Date.now()) {
  if (prefix === oldStatePrefix) return false
  const old = `${oldStatePrefix}%`
  const carried = db.all<{ updated_at: number }>(sql`SELECT updated_at FROM state WHERE name = 'carried-names'`)[0]

  if (carried) {
    if (now - carried.updated_at <= KEPT_FOR_MS) return false
    // What an earlier release wrote since, after a person went back to it, comes along first.
    db.run(sql`INSERT INTO state (name, key, value, updated_at)
      SELECT ${prefix} || substr(name, ${oldStatePrefix.length + 1}), key, value, updated_at FROM state
      WHERE name LIKE ${old} AND updated_at > ${carried.updated_at}
      ON CONFLICT (name, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      WHERE excluded.updated_at > state.updated_at`)
    db.run(sql`INSERT OR IGNORE INTO document (key, value)
      SELECT ${prefix} || substr(key, ${oldStatePrefix.length + 1}), value FROM document WHERE key LIKE ${old}`)
    db.run(sql`DELETE FROM state WHERE name LIKE ${old}`)
    db.run(sql`DELETE FROM document WHERE key LIKE ${old}`)

    return true
  }

  const start = oldStatePrefix.length + 1
  db.transaction((tx) => {
    tx.run(sql`INSERT OR IGNORE INTO state (name, key, value, updated_at)
      SELECT ${prefix} || substr(name, ${start}), key, value, updated_at FROM state WHERE name LIKE ${old}`)
    tx.run(sql`INSERT OR IGNORE INTO document (key, value)
      SELECT ${prefix} || substr(key, ${start}), value FROM document WHERE key LIKE ${old}`)
    // Add-ons turned off stay turned off under their new ids.
    tx.run(sql`INSERT OR IGNORE INTO plugin (id, enabled)
      SELECT ${prefix} || substr(id, ${start}), enabled FROM plugin WHERE id LIKE ${old}`)
    tx.run(sql`INSERT INTO state (name, key, value, updated_at) VALUES ('carried-names', 'at', '', ${now})`)
  })

  return false
}

/** The earlier settings file goes when the earlier rows do. Ours is there by then, or nothing is removed. */
export function dropEarlierSettings(file: string, prefix: string) {
  const earlier = earlierName(path.basename(file), prefix)

  if (earlier && existsSync(file)) rmSync(path.join(path.dirname(file), earlier), { force: true })
}
