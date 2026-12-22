export * as MemoryStore from "./store.bun.js"

import { Database } from "bun:sqlite"
import { createHash } from "node:crypto"
import {
  chmodSync,
  closeSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  writeFileSync,
} from "node:fs"
import { userInfo } from "node:os"
import { join } from "node:path"
import { credentialValues, redact } from "./scrub.js"
import type { Handoffs, Query, Read, Revision, Session } from "./contract.js"
import { find, handoffs, prior, read, search } from "./retrieval.js"

const harness = "openrho"
const version = "3"
const schema = `
  CREATE VIRTUAL TABLE IF NOT EXISTS chunks USING fts5(
    text, session UNINDEXED, harness UNINDEXED, project UNINDEXED, started UNINDEXED,
    topic UNINDEXED, note UNINDEXED, turn UNINDEXED, role UNINDEXED, tenant UNINDEXED,
    tokenize = 'porter unicode61'
  );
  CREATE VIRTUAL TABLE IF NOT EXISTS skills USING fts5(
    text, name UNINDEXED, origin UNINDEXED, path UNINDEXED, tenant UNINDEXED,
    tokenize = 'porter unicode61'
  );
  CREATE TABLE IF NOT EXISTS sources (note TEXT PRIMARY KEY, stamp TEXT NOT NULL, chunks INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS openrho_sessions (
    id TEXT PRIMARY KEY, project_key TEXT NOT NULL, project TEXT NOT NULL, started INTEGER NOT NULL,
    updated INTEGER NOT NULL, topic TEXT NOT NULL, summary TEXT NOT NULL, turns INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS openrho_sessions_project ON openrho_sessions (project_key, updated DESC);
  CREATE TABLE IF NOT EXISTS openrho_forgotten (project_key TEXT PRIMARY KEY, before INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS openrho_pauses (start INTEGER PRIMARY KEY, end INTEGER);
`

export function open(data: string) {
  const user = userInfo()
  const tenant =
    "local-" +
    createHash("sha256")
      .update(JSON.stringify([user.uid, user.username, user.homedir]))
      .digest("hex")
      .slice(0, 24)
  const root = join(data, "memory")
  const meta = join(root, "_meta")
  const index = join(meta, "index.db")
  for (const directory of [root, meta]) {
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    if (!lstatSync(directory).isDirectory()) throw new Error("Memory directory is not a private directory")
    if (process.platform !== "win32") chmodSync(directory, 0o700)
  }
  const fd = openSync(index, constants.O_WRONLY | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0), 0o600)
  closeSync(fd)
  if (process.platform !== "win32") chmodSync(index, 0o600)

  function connect() {
    const db = new Database(index, { create: false, strict: true })
    try {
      db.exec("PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON")
      return db
    } catch (error) {
      db.close()
      throw error
    }
  }

  using db = connect()
  db.transaction(() => {
    const initialized = db.query("SELECT name FROM sqlite_master WHERE name = 'meta'").get()
    if (initialized) verify(db)
    db.exec("CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT); " + schema)
    db.query("INSERT OR IGNORE INTO meta VALUES ('tenant', ?), ('version', ?)").run(tenant, version)
  }).immediate()
  try {
    writeFileSync(
      join(root, "config.toml"),
      `[tenant]\nname = "${tenant}"\nprofile = "lite"\n\n[embed]\nbackend = "none"\n\n[rerank]\nbackend = "none"\n`,
      { mode: 0o600, flag: "wx" },
    )
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error
  }

  function verify(db: Database) {
    const stamp = db.query<{ value: string }, [string]>("SELECT value FROM meta WHERE key = ?")
    if (stamp.get("tenant")?.value !== tenant || stamp.get("version")?.value !== version)
      throw new Error("Memory index tenant or version does not match")
  }

  function withIndex<T>(use: (db: Database) => T, write = false): T {
    using db = connect()
    const transaction = db.transaction(() => {
      verify(db)
      return use(db)
    })
    return write ? transaction.immediate() : transaction()
  }

  // The person's standing rules, one per line, loaded at every session start.
  function rules() {
    const path = join(root, "RULES.md")
    if (!existsSync(path)) return undefined
    const text = readFileSync(path, "utf8").trim()
    if (!text) return undefined
    return { date: lstatSync(path).mtime.toISOString(), text: redact(text, credentialValues(text, true)) }
  }

  const enabled = (db: Database) => !db.query("SELECT 1 FROM openrho_pauses WHERE end IS NULL").get()
  const eligible = (db: Database, row: Revision) =>
    enabled(db) &&
    !db
      .query(
        `SELECT 1 FROM openrho_forgotten WHERE project_key = ? AND before >= ?
       UNION ALL SELECT 1 FROM openrho_pauses WHERE start <= ? AND (end IS NULL OR end > ?)
       UNION ALL SELECT 1 FROM openrho_sessions WHERE id = ? AND updated >= ?`,
      )
      .get(row.projectKey, row.started, row.started, row.started, row.id, row.updated)

  return {
    tenant,
    folder: root,
    enabled: () => withIndex(enabled),
    setEnabled: (value: boolean, at = Date.now()) =>
      withIndex((db) => {
        if (enabled(db) === value) return
        if (value) db.query("UPDATE openrho_pauses SET end = ? WHERE end IS NULL").run(at)
        else db.query("INSERT INTO openrho_pauses VALUES (?, NULL)").run(at)
      }, true),
    needsIndex: (revision: Revision) => withIndex((db) => eligible(db, revision)),
    index: (session: Session) =>
      withIndex((db) => {
        if (!eligible(db, session)) return
        const paused = db.query<{ start: number; end: number }, []>("SELECT start, end FROM openrho_pauses").all()
        const visible = session.turns.filter(
          (turn) => !paused.some((pause) => pause.start <= turn.at && turn.at < pause.end),
        )
        const values = visible.flatMap((turn) => credentialValues(turn.text, turn.role === "user"))
        values.push(...credentialValues(session.topic, true), ...credentialValues(session.project, true))
        const turns = visible
          .map((turn) => ({
            ...turn,
            text: [redact(turn.text, values), ...(turn.tools ?? []).map((name) => "Tool: " + redact(name, values))]
              .filter(Boolean)
              .join("\n"),
          }))
          .filter((turn) => turn.text.trim())
        const last = (role: "user" | "assistant") =>
          turns
            .findLast((turn) => turn.role === role)
            ?.text.trim()
            .slice(0, 360)
        const summary = [
          last("user") && "User: " + last("user"),
          last("assistant") && "Assistant: " + last("assistant"),
        ]
          .filter(Boolean)
          .join("\n")
        const project = redact(session.project, values)
        const topic = redact(session.topic, values)
        const note = "openrho:" + session.id
        db.query("DELETE FROM chunks WHERE tenant = ? AND note = ?").run(tenant, note)
        const insert = db.query("INSERT INTO chunks VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        let chunks = 0
        for (const turn of turns) {
          const date = new Date(turn.at).toISOString()
          for (const passage of turn.text.match(/[\s\S]{1,1200}/gu) ?? []) {
            insert.run(passage, session.id, harness, project, date, topic, note, ++chunks, turn.role, tenant)
          }
        }
        db.query("INSERT OR REPLACE INTO sources VALUES (?, ?, ?)").run(note, String(session.updated), chunks)
        db.query("INSERT OR REPLACE INTO openrho_sessions VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
          session.id,
          session.projectKey,
          project,
          session.started,
          session.updated,
          topic,
          summary,
          turns.length,
        )
      }, true),
    forget: (key: string, at = Date.now()) =>
      withIndex((db) => {
        db.query(
          "INSERT INTO openrho_forgotten VALUES (?, ?) ON CONFLICT(project_key) DO UPDATE SET before = MAX(before, excluded.before)",
        ).run(key, at)
        db.query(
          "DELETE FROM sources WHERE note IN (SELECT 'openrho:' || id FROM openrho_sessions WHERE project_key = ?)",
        ).run(key)
        const deleted = db
          .query(
            "DELETE FROM chunks WHERE tenant = ? AND note IN (SELECT 'openrho:' || id FROM openrho_sessions WHERE project_key = ?)",
          )
          .run(tenant, key)
        db.query("DELETE FROM openrho_sessions WHERE project_key = ?").run(key)
        // Rebuild FTS shadow postings so deleted tokens disappear even on SQLite before FTS5 secure-delete.
        if (deleted.changes) db.exec("INSERT INTO chunks(chunks) VALUES ('rebuild')")
        return deleted.changes
      }, true),
    search: (input: Query) => withIndex((db) => search(db, tenant, input, enabled(db))),
    find: (input: Pick<Query, "query" | "limit">) => withIndex((db) => find(db, tenant, input, enabled(db))),
    read: (input: Read) => withIndex((db) => read(db, tenant, input, enabled(db))),
    handoffs: (input: Handoffs) => withIndex((db) => handoffs(db, input, enabled(db))),
    context: (input: Pick<Revision, "id" | "projectKey" | "started">) =>
      withIndex((db) => (enabled(db) ? prior(db, input, rules()) : undefined)),
  }
}

export type Store = ReturnType<typeof open>
