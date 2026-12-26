export * as PullRequest from "./pull-request.js"

import { Schema } from "effect"
import { NonNegativeInt, optional } from "./schema.js"

export const Info = Schema.Struct({
  number: NonNegativeInt,
  title: Schema.String,
  state: Schema.Literals(["open", "draft", "merged", "closed"]),
  url: Schema.String,
  branch: Schema.String,
  base: Schema.String,
  author: Schema.String,
  /** ISO time. */
  updatedAt: Schema.String,
  /** How its checks stand; null when it has none. */
  checks: Schema.NullOr(Schema.Struct({ passed: NonNegativeInt, failed: NonNegativeInt, running: NonNegativeInt })),
  review: Schema.NullOr(Schema.Literals(["approved", "changes_requested", "waiting"])),
  /** Only when it cannot be merged before somebody settles the same lines changed twice. */
  conflict: Schema.optional(Schema.Boolean),
  /** The chat here that opened it, and the agent in it. Left out for one that was opened any other way. */
  openedBy: Schema.optional(Schema.Struct({ sessionID: Schema.String, agent: Schema.String })),
}).annotate({ identifier: "PullRequest.Info" })
export interface Info extends Schema.Schema.Type<typeof Info> {}

export const List = Schema.Struct({
  /** Why the list may be empty, so a window can say what to do: get GitHub's `gh`, sign it in, or there is no repo. */
  access: Schema.Literals(["ready", "no_gh", "signed_out", "no_remote"]),
  items: Schema.Array(Info),
}).annotate({ identifier: "PullRequest.List" })
export interface List extends Schema.Schema.Type<typeof List> {}

/** One check of a pull request, by name, as GitHub's own `gh pr checks` lists it. */
export const Check = Schema.Struct({
  name: Schema.String,
  /** What it stands at, in one word a page can show. */
  state: Schema.Literals(["passed", "failed", "running", "skipped"]),
  /** GitHub's own word for it, e.g. SUCCESS, FAILURE or IN_PROGRESS. */
  word: Schema.String,
  /** The workflow that ran it, when GitHub names one. */
  workflow: optional(Schema.String),
  /** Its page on GitHub. */
  link: optional(Schema.String),
  /** The GitHub Actions job, when the check is one and its log can be read. */
  job: optional(Schema.String),
}).annotate({ identifier: "PullRequest.Check" })
export interface Check extends Schema.Schema.Type<typeof Check> {}

export const Checks = Schema.Struct({
  /** Why the list may be empty, so a window can say what to do: get GitHub's `gh`, sign it in, or there is no repo. */
  access: Schema.Literals(["ready", "no_gh", "signed_out", "no_remote"]),
  items: Schema.Array(Check),
}).annotate({ identifier: "PullRequest.Checks" })
export interface Checks extends Schema.Schema.Type<typeof Checks> {}

/** The last lines of one failed check's log, as plain text. */
export const CheckLog = Schema.Struct({
  /** `no_log` is a check GitHub keeps no log for, such as another site's own status. */
  access: Schema.Literals(["ready", "no_gh", "signed_out", "no_remote", "no_log"]),
  text: optional(Schema.String),
}).annotate({ identifier: "PullRequest.CheckLog" })
export interface CheckLog extends Schema.Schema.Type<typeof CheckLog> {}
