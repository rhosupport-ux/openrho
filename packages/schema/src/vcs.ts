export * as Vcs from "./vcs.js"

import { Schema } from "effect"
import { NonNegativeInt, optional } from "./schema.js"

/** How far HEAD stands from the base it came from, and from its own copy on a remote. */
export const Counts = Schema.Struct({
  /** Commits HEAD has that the base does not. */
  ahead: NonNegativeInt,
  /** Commits the base has that HEAD does not. */
  behind: NonNegativeInt,
  /** Commits HEAD has that its upstream does not; absent when the branch has no upstream. */
  unpushed: optional(NonNegativeInt),
  /** The upstream branch's name, e.g. origin/fix. */
  upstream: optional(Schema.String),
}).annotate({ identifier: "Vcs.Counts" })
export interface Counts extends Schema.Schema.Type<typeof Counts> {}

export const Branch = Schema.Struct({
  current: optional(Schema.String),
  default: optional(Schema.String),
  /** Commits HEAD has that the base does not, when the provider counts them. */
  ahead: optional(NonNegativeInt),
  /** Commits the base has that HEAD does not, when the provider counts them. */
  behind: optional(NonNegativeInt),
  /** Commits HEAD has that its upstream does not; absent when the branch has no upstream. */
  unpushed: optional(NonNegativeInt),
  /** The upstream branch's name, e.g. origin/fix. */
  upstream: optional(Schema.String),
}).annotate({ identifier: "Vcs.Branch" })
export interface Branch extends Schema.Schema.Type<typeof Branch> {}

export const Info = Schema.Struct({
  provider: optional(Schema.String),
  branch: Branch,
}).annotate({ identifier: "Vcs.Info" })
export interface Info extends Schema.Schema.Type<typeof Info> {}

export const BranchList = Schema.Array(Schema.String).annotate({ identifier: "Vcs.BranchList" })
export type BranchList = typeof BranchList.Type

export const Base = Schema.Struct({
  name: Schema.String,
  ref: Schema.String,
  source: Schema.Literals(["reflog", "default"]),
}).annotate({ identifier: "Vcs.Base" })
export interface Base extends Schema.Schema.Type<typeof Base> {}

export const Mode = Schema.Literals(["working", "branch", "committed"]).annotate({ identifier: "Vcs.Mode" })
export type Mode = typeof Mode.Type

/** How a diff lists untracked files: one by one, or each untracked folder as one `dir/` entry. */
export const Untracked = Schema.Literals(["files", "folders"]).annotate({ identifier: "Vcs.Untracked" })
export type Untracked = typeof Untracked.Type

export const FileStatus = Schema.Struct({
  file: Schema.String,
  additions: NonNegativeInt,
  deletions: NonNegativeInt,
  status: Schema.Literals(["added", "deleted", "modified"]),
}).annotate({ identifier: "Vcs.FileStatus" })
export interface FileStatus extends Schema.Schema.Type<typeof FileStatus> {}
