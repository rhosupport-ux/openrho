export * as Pushed from "./pushed.js"

import { Schema } from "effect"
import { PullRequest } from "./pull-request.js"
import { NonNegativeInt } from "./schema.js"

/** A branch that a chat's agent pushed, as git wrote it down, and what became of it on GitHub. */
export const Info = Schema.Struct({
  sessionID: Schema.String,
  agent: Schema.String,
  /** `owner/name`, or the name of the place it went to. */
  repo: Schema.String,
  branch: Schema.String,
  /** The branch it would go into. The same as `branch`: pushed straight to it. Null: there is none to compare with. */
  base: Schema.NullOr(Schema.String),
  /** The copy on this computer it was pushed from. */
  folder: Schema.String,
  /** Unix milliseconds. */
  at: Schema.Finite,
  files: NonNegativeInt,
  additions: NonNegativeInt,
  deletions: NonNegativeInt,
  /** GitHub's page that shows the change and opens a pull request; null for a push to anywhere else. */
  page: Schema.NullOr(Schema.String),
  pull: Schema.NullOr(PullRequest.Info),
  /** Merged, and online by GitHub's own word: the address, or "" where GitHub names none. */
  live: Schema.NullOr(Schema.String),
}).annotate({ identifier: "Pushed.Info" })
export interface Info extends Schema.Schema.Type<typeof Info> {}

export const List = Schema.Struct({
  /** Whether GitHub was asked; anything but "ready" says why the pull requests may be old or missing. */
  access: Schema.Literals(["ready", "no_gh", "signed_out", "no_remote", "not_asked"]),
  items: Schema.Array(Info),
  /** The branch the asked chat's folder is on, when none of its own pushes made it. `at` is 0: nobody noted a push. */
  here: Schema.NullOr(Info),
}).annotate({ identifier: "Pushed.List" })
export interface List extends Schema.Schema.Type<typeof List> {}

export const Open = Schema.Struct({
  sessionID: Schema.String,
  repo: Schema.String,
  branch: Schema.String,
  draft: Schema.Boolean,
}).annotate({ identifier: "Pushed.Open" })
export interface Open extends Schema.Schema.Type<typeof Open> {}
