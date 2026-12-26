export * as GitHub from "./github.js"

import { Schema } from "effect"
import { PullRequest } from "./pull-request.js"
import { NonNegativeInt } from "./schema.js"

/** Whether GitHub's program `gh` is on this computer and signed in, so a window can say what to do. */
export const Access = Schema.Literals(["ready", "no_gh", "signed_out"])
export type Access = typeof Access.Type

export const Pull = Schema.Struct({
  ...PullRequest.Info.fields,
  /** "owner/name" */
  repo: Schema.String,
  /** Its review is asked of this person, or it is theirs and a check failed or a change was asked for. */
  needsYou: Schema.Boolean,
}).annotate({ identifier: "GitHub.Pull" })
export interface Pull extends Schema.Schema.Type<typeof Pull> {}

export const Pulls = Schema.Struct({ access: Access, items: Schema.Array(Pull) }).annotate({
  identifier: "GitHub.Pulls",
})
export interface Pulls extends Schema.Schema.Type<typeof Pulls> {}

export const Check = Schema.Struct({
  name: Schema.String,
  state: Schema.Literals(["passed", "failed", "running", "skipped"]),
  /** What the check says about itself, when it says something. */
  detail: Schema.optional(Schema.String),
  url: Schema.optional(Schema.String),
}).annotate({ identifier: "GitHub.Check" })
export interface Check extends Schema.Schema.Type<typeof Check> {}

export const Said = Schema.Struct({
  author: Schema.String,
  /** ISO time. */
  at: Schema.String,
  text: Schema.String,
  /** The file it is about. */
  file: Schema.optional(Schema.String),
}).annotate({ identifier: "GitHub.Said" })
export interface Said extends Schema.Schema.Type<typeof Said> {}

export const PullDetail = Schema.Struct({
  pull: Pull,
  text: Schema.String,
  tests: Schema.Array(Check),
  added: NonNegativeInt,
  removed: NonNegativeInt,
  /** The change as `git diff` writes it; cut when it is very long. */
  diff: Schema.String,
  cut: Schema.Boolean,
  talk: Schema.Array(Said),
}).annotate({ identifier: "GitHub.PullDetail" })
export interface PullDetail extends Schema.Schema.Type<typeof PullDetail> {}

export const Address = Schema.String.check(
  Schema.isPattern(/^https:\/\/[\w.-]+\/[\w.-]+\/[\w.-]+\/pull\/\d+$/),
).annotate({ description: "The address of a pull request." })

export const Comment = Schema.Struct({ url: Address, text: Schema.String.check(Schema.isPattern(/\S/u)) }).annotate({
  identifier: "GitHub.Comment",
})
export interface Comment extends Schema.Schema.Type<typeof Comment> {}

export const Repo = Schema.Struct({
  /** "owner/name" */
  name: Schema.String,
  url: Schema.String,
  private: Schema.Boolean,
  /** ISO time of the last push. */
  changedAt: Schema.optional(Schema.String),
  /** Where it already is on this computer. */
  directory: Schema.optional(Schema.String),
}).annotate({ identifier: "GitHub.Repo" })
export interface Repo extends Schema.Schema.Type<typeof Repo> {}

export const Repos = Schema.Struct({
  access: Access,
  login: Schema.optional(Schema.String),
  items: Schema.Array(Repo),
}).annotate({ identifier: "GitHub.Repos" })
export interface Repos extends Schema.Schema.Type<typeof Repos> {}

export const SignIn = Schema.Struct({
  state: Schema.Literals(["idle", "waiting", "done", "failed"]),
  /** What the person types at `url`. */
  code: Schema.optional(Schema.String),
  url: Schema.optional(Schema.String),
  message: Schema.optional(Schema.String),
}).annotate({ identifier: "GitHub.SignIn" })
export interface SignIn extends Schema.Schema.Type<typeof SignIn> {}

export const CloneInput = Schema.Struct({
  // Only addresses that fetch: git also knows ones that run a program.
  url: Schema.String.check(Schema.isPattern(/^(?:https:\/\/|ssh:\/\/|git@[\w.-]+:)[^\s]+$/u)),
  directory: Schema.NonEmptyString.annotate({ description: "A folder that is not there yet, or is empty." }),
}).annotate({ identifier: "GitHub.CloneInput" })
export interface CloneInput extends Schema.Schema.Type<typeof CloneInput> {}

export const Clone = Schema.Struct({
  id: Schema.String,
  url: Schema.String,
  directory: Schema.String,
  state: Schema.Literals(["running", "done", "failed"]),
  /** 0 to 100, as git counts it. */
  percent: NonNegativeInt,
  message: Schema.optional(Schema.String),
}).annotate({ identifier: "GitHub.Clone" })
export interface Clone extends Schema.Schema.Type<typeof Clone> {}
