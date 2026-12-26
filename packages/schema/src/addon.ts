export * as Addon from "./addon.js"

import { Schema } from "effect"
import { optional } from "./schema.js"

/** One add-on card: what the list publishes, and what this computer has of it. */
export interface Info extends Schema.Schema.Type<typeof Info> {}
export const Info = Schema.Struct({
  name: Schema.String,
  title: Schema.String,
  line: Schema.String,
  picture: Schema.String.pipe(optional),
  price: Schema.String,
  version: Schema.String,
  size: Schema.Finite,
  installed: Schema.String.pipe(optional),
  on: Schema.Boolean,
  update: Schema.Boolean,
}).annotate({ identifier: "Addon.Info" })

export interface List extends Schema.Schema.Type<typeof List> {}
export const List = Schema.Struct({
  /** Our list did not answer: only what is already installed is shown. */
  unreachable: Schema.Boolean,
  items: Schema.Array(Info),
}).annotate({ identifier: "Addon.List" })
