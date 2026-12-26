export * as MemoryDisk from "./memory-disk.js"

import { Schema } from "effect"
import { NonNegativeInt, PositiveInt, optional } from "./schema.js"

/** Bytes on a disk or in memory: what there is, and what can still be given out. Zero total means it was not read. */
export const Space = Schema.Struct({
  total: NonNegativeInt,
  free: NonNegativeInt,
}).annotate({ identifier: "MemoryDisk.Space" })
export interface Space extends Schema.Schema.Type<typeof Space> {}

/** The four places of OpenRho's own that take room: folder copies, models, downloads and caches, logs. */
export const PlaceID = Schema.Literals(["copies", "models", "downloads", "logs"]).annotate({
  identifier: "MemoryDisk.PlaceID",
})
export type PlaceID = typeof PlaceID.Type

/** How much one place takes. `unreadable` counts the folders inside it that could not be read. */
export const Place = Schema.Struct({
  id: PlaceID,
  bytes: NonNegativeInt,
  unreadable: NonNegativeInt,
}).annotate({ identifier: "MemoryDisk.Place" })
export interface Place extends Schema.Schema.Type<typeof Place> {}

/** A model on this computer, as its runner names it. */
export const Model = Schema.Struct({
  /** Its name as its runner knows it, which is what clearing it names. */
  id: Schema.String,
  name: Schema.String,
  bytes: NonNegativeInt,
  /** Which program holds it, and so which one can take it away. */
  runner: Schema.Literals(["ollama", "lmstudio"]),
}).annotate({ identifier: "MemoryDisk.Model" })
export interface Model extends Schema.Schema.Type<typeof Model> {}

/** Everything the page reads at once: the two spaces, the app itself, models loaded now, and models left alone. */
export const State = Schema.Struct({
  memory: Space,
  disk: Space,
  /** The memory the engine itself holds. */
  app: NonNegativeInt,
  /** Models running on this computer right now, with the memory each takes. */
  loaded: Schema.Array(Model),
  /** Downloaded models that no chat used for 30 days and that Ollama would fetch again. */
  stale: Schema.Array(Model),
  /** What the caches take now; they come back by themselves. */
  caches: NonNegativeInt,
}).annotate({ identifier: "MemoryDisk.State" })
export interface State extends Schema.Schema.Type<typeof State> {}

export const Pids = Schema.Struct({
  pids: Schema.Array(PositiveInt),
}).annotate({ identifier: "MemoryDisk.Pids" })
export interface Pids extends Schema.Schema.Type<typeof Pids> {}

/** What one process holds, in bytes. A process that ended meanwhile has none. */
export const Process = Schema.Struct({
  pid: PositiveInt,
  bytes: NonNegativeInt,
}).annotate({ identifier: "MemoryDisk.Process" })
export interface Process extends Schema.Schema.Type<typeof Process> {}

/** Why a folder copy stayed, in a word the page turns into a sentence. */
export const StayReason = Schema.Literals([
  "changed",
  "locked",
  "keptFiles",
  "stash",
  "notOnRemote",
  "noRemoteAnswer",
  "running",
  "automation",
  "open",
  "recent",
  "shared",
  "unreadable",
  "inUse",
  "failed",
]).annotate({ identifier: "MemoryDisk.StayReason" })
export type StayReason = typeof StayReason.Type

/** What a day's look did: what went, and what stayed with its reason. */
export const CopyReport = Schema.Struct({
  /** When it looked, in milliseconds since the Unix epoch. */
  at: Schema.Finite,
  went: Schema.Array(
    Schema.Struct({ name: Schema.String, bytes: NonNegativeInt }).annotate({ identifier: "MemoryDisk.CopyWent" }),
  ),
  stayed: Schema.Array(
    Schema.Struct({ name: Schema.String, reason: StayReason, count: optional(NonNegativeInt) }).annotate({ identifier: "MemoryDisk.CopyStayed" }),
  ),
}).annotate({ identifier: "MemoryDisk.CopyReport" })
export interface CopyReport extends Schema.Schema.Type<typeof CopyReport> {}

/** The switch for clearing old folder copies, and what its last look did. */
export const Copies = Schema.Struct({
  enabled: Schema.Boolean,
  report: optional(CopyReport),
}).annotate({ identifier: "MemoryDisk.Copies" })
export interface Copies extends Schema.Schema.Type<typeof Copies> {}

/** What the person asks to clear: the caches, or one model the page offers, by its runner's name for it. */
export const Clear = Schema.Struct({
  what: Schema.Literals(["caches", "model"]),
  id: optional(Schema.String),
}).annotate({ identifier: "MemoryDisk.Clear" })
export interface Clear extends Schema.Schema.Type<typeof Clear> {}
