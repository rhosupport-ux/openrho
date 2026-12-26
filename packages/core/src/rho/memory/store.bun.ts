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
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { userInfo } from "node:os"
import { join } from "node:path"
import { credentialValues, redact } from "./scrub.js"
import type { File, Folder, Handoffs, Query, Read, Revision, Session } from "./contract.js"
import { RHO } from "../talks-to.js"
import { chats, entry, find, handoffs, matches, missing, owns, prior, read, search } from "./retrieval.js"

const harness = "openrho"
const version = "3"
const passages = `
  CREATE VIRTUAL TABLE IF NOT EXISTS chunks USING fts5(
    text, session UNINDEXED, harness UNINDEXED, project UNINDEXED, started UNINDEXED,
    topic UNINDEXED, note UNINDEXED, turn UNINDEXED, role UNINDEXED, tenant UNINDEXED,
    tokenize = 'porter unicode61'
  );
  CREATE TABLE IF NOT EXISTS sources (note TEXT PRIMARY KEY, stamp TEXT NOT NULL, chunks INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS openrho_rows (note TEXT PRIMARY KEY, first INTEGER NOT NULL, last INTEGER NOT NULL);
`
// Each folder has an index file of its own: reading a big repo never holds the chats up, and removing it is one file less.
const folderSchema = `
  ${passages}
  CREATE TABLE IF NOT EXISTS progress (one INTEGER PRIMARY KEY CHECK (one = 1), files INTEGER, done INTEGER, readAt INTEGER);
`
const schema = `
  ${passages}
  CREATE VIRTUAL TABLE IF NOT EXISTS skills USING fts5(
    text, name UNINDEXED, origin UNINDEXED, path UNINDEXED, tenant UNINDEXED,
    tokenize = 'porter unicode61'
  );
  CREATE TABLE IF NOT EXISTS openrho_sessions (
    id TEXT PRIMARY KEY, project_key TEXT NOT NULL, project TEXT NOT NULL, started INTEGER NOT NULL,
    updated INTEGER NOT NULL, topic TEXT NOT NULL, summary TEXT NOT NULL, turns INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS openrho_sessions_project ON openrho_sessions (project_key, updated DESC);
  CREATE TABLE IF NOT EXISTS openrho_forgotten (project_key TEXT PRIMARY KEY, before INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS openrho_forgotten_notes (note TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS openrho_edits (
    note TEXT PRIMARY KEY, text TEXT NOT NULL, at INTEGER NOT NULL, seen INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS openrho_folders (
    path TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE, name TEXT NOT NULL, repo INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS openrho_owners (note TEXT NOT NULL, owner TEXT NOT NULL, PRIMARY KEY (note, owner));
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
        `SELECT 1 FROM openrho_forgotten WHERE project_key IN (?, '*') AND before >= ?
       UNION ALL SELECT 1 FROM openrho_forgotten_notes WHERE note = 'openrho:' || ?
       UNION ALL SELECT 1 FROM openrho_pauses WHERE start <= ? AND (end IS NULL OR end > ?)
       UNION ALL SELECT 1 FROM openrho_sessions WHERE id = ? AND updated >= ?`,
      )
      .get(row.projectKey, row.started, row.id, row.started, row.started, row.id, row.updated)

  const drop = (db: Database, note: string) => {
    if (!db.query("DELETE FROM sources WHERE note = ?").run(note).changes) return 0
    // The word index cannot look a note up without reading all of itself, so each note's rows are kept beside it.
    const rows = db
      .query<{ first: number; last: number }, [string]>("DELETE FROM openrho_rows WHERE note = ? RETURNING first, last")
      .get(note)
    return rows
      ? db.query("DELETE FROM chunks WHERE rowid BETWEEN ? AND ?").run(rows.first, rows.last).changes
      : db.query("DELETE FROM chunks WHERE tenant = ? AND note = ?").run(tenant, note).changes
  }
  const keepRows = (db: Database, note: string, first: number, count: number) => {
    if (count) db.query("INSERT OR REPLACE INTO openrho_rows VALUES (?, ?, ?)").run(note, first, first + count - 1)
  }
  const nextRow = (db: Database) =>
    (db.query<{ last: number | null }, []>("SELECT max(rowid) AS last FROM chunks").get()?.last ?? 0) + 1
  /** Deletes one note with its words. The word index only marks what a plain delete takes, so it is written anew. */
  const erase = (db: Database, note: string) => {
    const erased = drop(db, note)
    if (erased) db.exec("INSERT INTO chunks(chunks) VALUES ('rebuild')")
    return erased
  }

  const card = (turns: readonly { role: string; text: string }[], role: string) =>
    turns
      .findLast((turn) => turn.role === role)
      ?.text.trim()
      .slice(0, 360)
  /** Writes a chat's words in place of what was there, and the card every new chat of its project starts with. */
  const keepChat = (
    db: Database,
    chat: Pick<Session, "id" | "projectKey" | "started" | "updated"> & { project: string; topic: string },
    turns: readonly { role: string; at: number; text: string }[],
  ) => {
    const note = "openrho:" + chat.id
    const summary = [
      card(turns, "note"),
      card(turns, "user") && "User: " + card(turns, "user"),
      card(turns, "assistant") && "Assistant: " + card(turns, "assistant"),
    ]
      .filter(Boolean)
      .join("\n")
    const first = nextRow(db)
    const insert = db.query("INSERT INTO chunks VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
    let chunks = 0
    for (const turn of turns) {
      const date = new Date(turn.at).toISOString()
      for (const passage of turn.text.match(/[\s\S]{1,1200}/gu) ?? []) {
        insert.run(passage, chat.id, harness, chat.project, date, chat.topic, note, ++chunks, turn.role, tenant)
      }
    }
    db.query("INSERT OR REPLACE INTO sources VALUES (?, ?, ?)").run(note, String(chat.updated), chunks)
    keepRows(db, note, first, chunks)
    db.query("INSERT OR REPLACE INTO openrho_sessions VALUES (?, ?, ?, ?, ?, ?, ?, ?)").run(
      chat.id,
      chat.projectKey,
      chat.project,
      chat.started,
      chat.updated,
      chat.topic,
      summary,
      turns.length,
    )
  }
  const setOwners = (db: Database, note: string, owners: readonly string[]) => {
    db.query("DELETE FROM openrho_owners WHERE note = ?").run(note)
    for (const owner of owners.length ? owners : [RHO])
      db.query("INSERT OR IGNORE INTO openrho_owners VALUES (?, ?)").run(note, owner)
  }
  const edited = (db: Database, note: string) =>
    db
      .query<
        { text: string; at: number; seen: number },
        [string]
      >("SELECT text, at, seen FROM openrho_edits WHERE note = ?")
      .get(note)
  /** What a chat's turns say as they are kept now, each whole again. */
  const kept = (db: Database, note: string) => {
    const turns: { role: string; at: number; text: string }[] = []
    for (const row of db
      .query<
        { role: string; started: string; text: string },
        [string, string]
      >("SELECT role, started, text FROM chunks WHERE tenant = ? AND note = ? AND role != 'note' ORDER BY rowid")
      .all(tenant, note)) {
      const at = Date.parse(row.started)
      const last = turns.at(-1)
      if (last?.at === at && last.role === row.role) last.text += row.text
      else turns.push({ role: row.role, at, text: row.text })
    }
    return turns
  }

  const folderKey = (path: string) => createHash("sha256").update(path).digest("hex").slice(0, 16)
  const folderFile = (key: string) => join(meta, `folder-${key}.db`)
  const isFile = (note: string) => note.startsWith("file:")
  const keyOf = (note: string) => note.slice(5, 21)
  const folderRows = (db: Database) =>
    db
      .query<
        { path: string; key: string; name: string; repo: number },
        []
      >("SELECT * FROM openrho_folders ORDER BY name, path")
      .all()

  function connectFolder(key: string) {
    const db = new Database(folderFile(key), { create: true, strict: true })
    try {
      if (process.platform !== "win32") chmodSync(folderFile(key), 0o600)
      // It only repeats what the folder says, so no write waits for the disk; a damaged one is read in again (`reset`).
      db.exec(
        "PRAGMA busy_timeout = 5000; PRAGMA journal_mode = MEMORY; PRAGMA synchronous = OFF; PRAGMA secure_delete = ON",
      )
      if (!db.query("SELECT 1 FROM sqlite_master WHERE name = 'progress'").get())
        db.transaction(() => {
          db.exec(folderSchema)
          db.exec("INSERT OR IGNORE INTO progress VALUES (1, 0, 0, NULL)")
        }).immediate()
      return db
    } catch (error) {
      db.close()
      throw error
    }
  }
  /** Undefined for a folder that was taken out. */
  function withFolder<T>(key: string, use: (db: Database) => T): T | undefined {
    if (!withIndex((db) => folderRows(db).some((row) => row.key === key))) return undefined
    using db = connectFolder(key)
    return db.transaction(() => use(db)).immediate()
  }
  /** Deletes the index files no folder belongs to. One that is just being read goes at the end of that. */
  function clear() {
    const keys = new Set(withIndex(folderRows).map((row) => row.key))
    for (const name of readdirSync(meta)) {
      const key = /^folder-([0-9a-f]{16})\.db/.exec(name)?.[1]
      if (!key || keys.has(key)) continue
      try {
        rmSync(join(meta, name), { force: true })
      } catch {}
    }
  }
  const forgetProject = (db: Database, key: string, at: number) => {
    db.query(
      "INSERT INTO openrho_forgotten VALUES (?, ?) ON CONFLICT(project_key) DO UPDATE SET before = MAX(before, excluded.before)",
    ).run(key, at)
    const rows = db.query<{ id: string }, [string]>("SELECT id FROM openrho_sessions WHERE project_key = ?").all(key)
    const erased = rows.reduce((sum, row) => sum + drop(db, "openrho:" + row.id), 0)
    db.query(
      "DELETE FROM openrho_edits WHERE note IN (SELECT 'openrho:' || id FROM openrho_sessions WHERE project_key = ?)",
    ).run(key)
    db.query(
      "DELETE FROM openrho_owners WHERE note IN (SELECT 'openrho:' || id FROM openrho_sessions WHERE project_key = ?)",
    ).run(key)
    db.query("DELETE FROM openrho_sessions WHERE project_key = ?").run(key)
    // Rebuild FTS shadow postings so deleted tokens disappear even on SQLite before FTS5 secure-delete.
    if (erased) db.exec("INSERT INTO chunks(chunks) VALUES ('rebuild')")
    return erased
  }
  const removeFolder = (path: string) => {
    const key = folderKey(path)
    const removed = withIndex((db) => {
      db.query("DELETE FROM openrho_forgotten_notes WHERE substr(note, 1, 22) = ?").run(`file:${key}:`)
      return db.query("DELETE FROM openrho_folders WHERE path = ?").run(path).changes
    }, true)
    clear()
    return removed
  }
  /** Every index with something in it, the chats first. */
  function everywhere<T>(use: (db: Database, enabled: boolean, chats: boolean) => T): T[] {
    const on = withIndex(enabled)
    const first = withIndex((db) => use(db, on, true))
    if (!on) return [first]
    return [
      first,
      ...withIndex(folderRows).flatMap((row) => {
        const found = withFolder(row.key, (db) => use(db, on, false))
        return found === undefined ? [] : [found]
      }),
    ]
  }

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
    /** A chat remembered by a version that did not write down whose it is. */
    needsOwners: (id: string) =>
      withIndex(
        (db) =>
          !!db
            .query(
              `SELECT 1 FROM openrho_sessions WHERE id = ?
               AND NOT EXISTS (SELECT 1 FROM openrho_owners WHERE note = 'openrho:' || ?)`,
            )
            .get(id, id),
      ),
    setOwners: (id: string, owners: readonly string[]) =>
      withIndex((db) => {
        if (db.query("SELECT 1 FROM openrho_sessions WHERE id = ?").get(id)) setOwners(db, "openrho:" + id, owners)
      }, true),
    /** Whether this owner was in the chat. A file of the person's folders is for every agent. */
    owns: (note: string, owner: string) => isFile(note) || withIndex((db) => owns(db, note, owner)),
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
        const project = redact(session.project, values)
        const topic = redact(session.topic, values)
        const note = "openrho:" + session.id
        // What the person wrote stands for everything they saw when they wrote it.
        const mine = edited(db, note)
        drop(db, note)
        keepChat(
          db,
          { ...session, project, topic },
          mine
            ? [{ role: "note", at: mine.at, text: mine.text }, ...turns.filter((turn) => turn.at > mine.seen)]
            : turns,
        )
        setOwners(db, note, session.owners ?? [])
      }, true),
    forget: (key: string, at = Date.now()) => withIndex((db) => forgetProject(db, key, at), true),
    /** One chat or one file. It is not read in again. */
    forgetNote: (note: string) => {
      withIndex((db) => db.query("INSERT OR IGNORE INTO openrho_forgotten_notes VALUES (?)").run(note), true)
      if (isFile(note)) return withFolder(keyOf(note), (db) => erase(db, note)) ?? 0
      return withIndex((db) => {
        db.query("DELETE FROM openrho_sessions WHERE 'openrho:' || id = ?").run(note)
        db.query("DELETE FROM openrho_edits WHERE note = ?").run(note)
        db.query("DELETE FROM openrho_owners WHERE note = ?").run(note)
        return erase(db, note)
      }, true)
    },
    /**
     * The person's own words for what a chat left in memory. The chat itself stays as it was; what was said in it after
     * `seen`, the last turn they had before them, comes after. False when memory has no such chat, is off, or there is
     * nothing to write.
     */
    editNote: (note: string, text: string, seen: number, at = Date.now()) =>
      withIndex((db) => {
        const chat =
          enabled(db) &&
          db
            .query<
              { id: string; projectKey: string; project: string; started: number; updated: number; topic: string },
              [string]
            >(
              `SELECT id, project_key AS projectKey, project, started, updated, topic
               FROM openrho_sessions WHERE 'openrho:' || id = ?`,
            )
            .get(note)
        if (!chat || !text.trim()) return false
        const words = redact(text.trim(), credentialValues(text, true))
        const later = kept(db, note).filter((turn) => turn.at > seen)
        db.query("INSERT OR REPLACE INTO openrho_edits VALUES (?, ?, ?, ?)").run(note, words, at, seen)
        erase(db, note)
        keepChat(db, chat, [{ role: "note", at, text: words }, ...later])
        return true
      }, true),
    /** Every chat of the note's project, or, for a file, its whole folder. */
    forgetAround: (note: string, at = Date.now()) => {
      if (isFile(note)) {
        const folder = withIndex(folderRows).find((row) => row.key === keyOf(note))
        return folder ? removeFolder(folder.path) : 0
      }
      return withIndex((db) => {
        const chat = db
          .query<
            { key: string },
            [string]
          >("SELECT project_key AS key FROM openrho_sessions WHERE 'openrho:' || id = ?")
          .get(note)
        return chat ? forgetProject(db, chat.key, at) : 0
      }, true)
    },
    forgetEverything: (at = Date.now()) => {
      withIndex((db) => {
        db.query(
          "INSERT INTO openrho_forgotten VALUES ('*', ?) ON CONFLICT(project_key) DO UPDATE SET before = MAX(before, excluded.before)",
        ).run(at)
        db.exec(`DROP TABLE chunks; DELETE FROM sources; DELETE FROM openrho_rows; DELETE FROM openrho_sessions;
          DELETE FROM openrho_folders; DELETE FROM openrho_forgotten_notes; DELETE FROM openrho_edits; DELETE FROM openrho_owners;
          ${passages}`)
      }, true)
      clear()
    },
    clear,
    folders: () =>
      withIndex(folderRows).map((row): Folder => {
        const state = withFolder(row.key, (db) =>
          db.query<Pick<Folder, "files" | "done" | "readAt">, []>("SELECT files, done, readAt FROM progress").get(),
        )
        return {
          path: row.path,
          name: row.name,
          repo: row.repo === 1,
          ...(state ?? { files: 0, done: 0, readAt: null }),
        }
      }),
    addFolder: (folder: Pick<Folder, "path" | "name" | "repo">) =>
      withIndex((db) => {
        db.query("INSERT OR IGNORE INTO openrho_folders VALUES (?, ?, ?, ?)").run(
          folder.path,
          folderKey(folder.path),
          folder.name,
          folder.repo ? 1 : 0,
        )
      }, true),
    removeFolder,
    /** Starts a folder's index over: the computer lost power in the middle of a write, for one. */
    reset: (path: string) => rmSync(folderFile(folderKey(path)), { force: true }),
    /** The state of each file read before, by its path inside the folder. */
    fileStamps: (path: string) => {
      const key = folderKey(path)
      const rows = withFolder(key, (db) =>
        db.query<{ note: string; stamp: string }, []>("SELECT note, stamp FROM sources").all(),
      )
      return new Map(rows?.map((row) => [row.note.slice(22), row.stamp]))
    },
    /** Writes a batch of files and how far the folder is. False when the folder was taken out meanwhile, or memory is off. */
    putFiles: (
      path: string,
      files: readonly File[],
      gone: readonly string[],
      progress: Pick<Folder, "files" | "done" | "readAt">,
    ) => {
      const key = folderKey(path)
      const notes = files.map((file) => `file:${key}:${file.path}`)
      const known = withIndex((db) => {
        const folder = enabled(db) && folderRows(db).find((row) => row.key === key)
        const forgotten = db.query("SELECT 1 FROM openrho_forgotten_notes WHERE note = ?")
        return folder && { name: folder.name, forgotten: new Set(notes.filter((note) => forgotten.get(note))) }
      })
      if (!known) return false
      const written = withFolder(key, (db) => {
        for (const file of gone) drop(db, `file:${key}:${file}`)
        const insert = db.query("INSERT INTO chunks VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
        files.forEach((file, index) => {
          const note = notes[index]
          drop(db, note)
          if (known.forgotten.has(note)) return
          const text = redact(file.text, credentialValues(file.text, true))
          const parts = text.trim() ? (text.match(/[\s\S]{1,1200}/gu) ?? []) : []
          const date = new Date(file.at).toISOString()
          const first = nextRow(db)
          parts.forEach((part, at) =>
            insert.run(part, note, "folder", known.name, date, file.path, note, at + 1, "file", tenant),
          )
          db.query("INSERT OR REPLACE INTO sources VALUES (?, ?, ?)").run(note, file.stamp, parts.length)
          keepRows(db, note, first, parts.length)
        })
        db.query("UPDATE progress SET files = ?, done = ?, readAt = ?").run(
          progress.files,
          progress.done,
          progress.readAt,
        )
        return true
      })
      return written === true
    },
    /** Writes the word index together a little, which is when the words of deleted files leave it. True while there is more. */
    tidy: (path: string) =>
      withFolder(folderKey(path), (db) => {
        const changes = () => db.query<{ n: number }, []>("SELECT total_changes() AS n").get()!.n
        const before = changes()
        db.exec("INSERT INTO chunks(chunks, rank) VALUES ('merge', -50)")
        return changes() - before >= 2
      }) ?? false,
    chats: (limit?: number) => withIndex((db) => (enabled(db) ? chats(db, limit) : [])),
    entry: (note: string) => {
      if (!isFile(note))
        return withIndex((db) => {
          const found = enabled(db) ? entry(db, tenant, note) : undefined
          if (!found) return undefined
          const mine = edited(db, note)
          const updated = db
            .query<{ updated: number }, [string]>("SELECT updated FROM openrho_sessions WHERE 'openrho:' || id = ?")
            .get(note)?.updated
          return {
            ...found,
            at: Math.max(mine?.at ?? 0, updated ?? found.at),
            seen: kept(db, note).at(-1)?.at ?? mine?.seen ?? found.at,
          }
        })
      const folder = withIndex((db) =>
        enabled(db) ? folderRows(db).find((row) => row.key === keyOf(note)) : undefined,
      )
      return folder && withFolder(folder.key, (db) => entry(db, tenant, note, join(folder.path, note.slice(22))))
    },
    // With an owner these find only the chats that one was in; without one, as on the Memory page, all of them.
    search: (input: Query, owner?: string) =>
      search(everywhere((db, on, chats) => matches(db, tenant, input, on, 6, chats ? owner : undefined))),
    find: (input: Pick<Query, "query" | "limit">, owner?: string) =>
      find(everywhere((db, on, chats) => matches(db, tenant, input, on, 10, chats ? owner : undefined))),
    read: (input: Read, owner?: string) => {
      const on = withIndex(enabled)
      const note = input.note.includes(":") ? input.note : "openrho:" + input.note
      if (owner !== undefined && !isFile(note) && !withIndex((db) => owns(db, note, owner))) return missing(input.note)
      const use = (db: Database) => read(db, tenant, input, on)
      return (isFile(input.note) ? withFolder(keyOf(input.note), use) : undefined) ?? withIndex(use)
    },
    handoffs: (input: Handoffs, owner?: string) => withIndex((db) => handoffs(db, input, enabled(db), owner)),
    context: (input: Pick<Revision, "id" | "projectKey" | "started">, owner?: string) =>
      withIndex((db) => (enabled(db) ? prior(db, input, rules(), owner) : undefined)),
  }
}

export type Store = ReturnType<typeof open>
