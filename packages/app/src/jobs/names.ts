import type { JobInfo } from "@openrho/client/promise"
import { Schema } from "effect"
import { reconcile, type SetStoreFunction, type Store } from "solid-js/store"
import { Persist, persisted } from "@/runtime/persistence/storage"

/** How long a name stays after its job was last listed. The engine keeps about 25 finished jobs. */
export const NAME_KEEP_MS = 30 * 24 * 60 * 60_000

/** A listed job is marked seen at most this often, so a list that refreshes every second does not write every second. */
const SEEN_AGAIN_MS = 24 * 60 * 60_000

const Named = Schema.Struct({
  name: Schema.String,
  /** The command it ran, to offer this name again when the same command starts in the same chat. */
  command: Schema.optional(Schema.String),
  sessionID: Schema.String,
  /** When the job was last listed, in milliseconds since the Unix epoch. */
  seen: Schema.Number,
})

const Offered = Schema.Struct({
  name: Schema.String,
  seen: Schema.Number,
})

/** What the app keeps: the names, and the name last given to each command. */
export const Names = Schema.Struct({
  /** By computer and job id. */
  jobs: Schema.Record(Schema.String, Named),
  /** By computer, chat and command: the name last given to a job that ran it. */
  recent: Schema.Record(Schema.String, Offered),
})

export type NamesState = typeof Names.Type

export const INITIAL: NamesState = { jobs: {}, recent: {} }

const jobKey = (server: string, id: string) => `${server}\0${id}`

const commandKey = (server: string, sessionID: string, command: string) => `${server}\0${sessionID}\0${command}`

const commandOf = (row: JobInfo) => (row.kind === "shell" ? row.command : undefined)

/** The names a person gave jobs: this computer's own, by job id, and the name last given to each command. */
export function jobNamesFrom(store: Store<NamesState>, setStore: SetStoreFunction<NamesState>) {
  const nameFor = (server: string, row: JobInfo) => store.jobs[jobKey(server, row.id)]?.name

  /** What the rename dialog starts with: this job's own name, or the one given to the command it runs again. */
  const offer = (server: string, row: JobInfo) => {
    const own = nameFor(server, row)

    if (own) return own
    const command = commandOf(row)

    if (!command) return

    return store.recent[commandKey(server, row.sessionID, command)]?.name
  }

  /** Names a job, or gives its first name back when the name is empty. */
  const rename = (server: string, row: JobInfo, name: string) => {
    const trimmed = name.trim()
    const key = jobKey(server, row.id)
    const command = commandOf(row)
    const recent = command ? commandKey(server, row.sessionID, command) : undefined
    const jobs = { ...store.jobs }
    const recentNames = { ...store.recent }
    const now = Date.now()

    if (!trimmed) {
      delete jobs[key]

      if (recent) delete recentNames[recent]
    } else {
      jobs[key] = { name: trimmed, command, sessionID: row.sessionID, seen: now }

      if (recent) recentNames[recent] = { name: trimmed, seen: now }
    }

    setStore(reconcile({ jobs, recent: recentNames }))
  }

  /** Marks the named jobs that are listed as seen, and drops names no job has carried for 30 days. */
  const keep = (rows: readonly { server: string; row: JobInfo }[]) => {
    const now = Date.now()
    const listed = new Map(rows.map((item) => [jobKey(item.server, item.row.id), item]))
    const jobs = { ...store.jobs }
    const recentNames = { ...store.recent }
    let changed = false

    for (const [key, named] of Object.entries(jobs)) {
      const item = listed.get(key)

      if (!item) {
        if (now - named.seen > NAME_KEEP_MS) {
          delete jobs[key]
          changed = true
        }

        continue
      }

      if (now - named.seen <= SEEN_AGAIN_MS) continue
      jobs[key] = { ...named, seen: now }
      const recent = named.command ? commandKey(item.server, named.sessionID, named.command) : undefined
      const offered = recent ? recentNames[recent] : undefined

      if (recent && offered) recentNames[recent] = { ...offered, seen: now }
      changed = true
    }

    for (const [key, offered] of Object.entries(recentNames)) {
      if (now - offered.seen > NAME_KEEP_MS) {
        delete recentNames[key]
        changed = true
      }
    }

    if (changed) setStore(reconcile({ jobs, recent: recentNames }))
  }

  return { nameFor, offer, rename, keep }
}

export type JobNames = ReturnType<typeof jobNamesFrom>

/** The app's own store for the names, kept on this computer. */
export function createJobNames(): JobNames {
  const [store, setStore] = persisted({ ...Persist.global("job-names"), sync: true }, Names, INITIAL)

  return jobNamesFrom(store, setStore)
}

export type TerminalRenamer = {
  update: (input: { ptyID: string; title: string | null }) => Promise<object>
}

/** A terminal's name goes through the engine, so every window sees it; an empty one gives its first title back. */
export async function renameTerminal(api: TerminalRenamer, ptyID: string, name: string) {
  const title = name.trim()

  await api.update({ ptyID, title: title ? title : null })
}
