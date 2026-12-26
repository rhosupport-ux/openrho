export * as SessionRecord from "./record.js"

import { Effect, Option, Schema } from "effect"

const Checkpoint = Schema.Struct({ hash: Schema.String, claudeMessageID: Schema.optional(Schema.String) })
export type Checkpoint = typeof Checkpoint.Type
const Record = Schema.Struct({
  claudeSessionID: Schema.String,
  history: Schema.optional(Schema.Array(Checkpoint)),
  // After cancellation, Claude owns the partial reply; history ends at the input it received.
  interrupted: Schema.optional(Schema.Boolean),
})
export type Record = typeof Record.Type
// The tool names in the saved Claude transcript. 2.5.9 sent OpenRho's; a chat saved then is not resumed, so it starts
// a new Claude session from our own history and those names never go to Anthropic again.
const NAMES = "openrho"
const Stored = Schema.Struct({ ...Record.fields, names: Schema.Literal(NAMES) })

export interface Storage {
  readonly get: (key: string) => Effect.Effect<unknown>
  readonly set: (key: string, value: Record) => Effect.Effect<void>
  readonly remove: (key: string) => Effect.Effect<void>
  readonly scan: (options: { readonly prefix: string }) => Effect.Effect<{
    readonly entries: readonly { readonly key: string }[]
  }>
}

export function make(storage: Storage) {
  return {
    get: Effect.fn("SessionRecord.get")(function* (sessionID: string, configDir?: string) {
      const saved = Schema.decodeUnknownOption(Stored)(yield* storage.get(key(sessionID, configDir)))
      if (Option.isNone(saved)) return undefined
      const { names: _, ...record } = saved.value
      return record
    }),
    set: (sessionID: string, record: Record, configDir?: string) => {
      const stored = { ...record, names: NAMES } as const
      return storage.set(key(sessionID, configDir), stored)
    },
    remove: Effect.fn("SessionRecord.remove")(function* (sessionID: string) {
      yield* storage.remove(key(sessionID))
      const folders = yield* storage.scan({ prefix: `${key(sessionID)}:` })
      for (const entry of folders.entries) yield* storage.remove(entry.key)
    }),
  }
}

// Each Claude config folder has its own transcripts, so a chat keeps one record per folder.
function key(sessionID: string, configDir?: string) {
  return configDir ? `sessions/${sessionID}:${configDir}` : `sessions/${sessionID}`
}
