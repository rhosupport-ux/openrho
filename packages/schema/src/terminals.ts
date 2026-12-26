export * as Terminals from "./terminals.js"

import { Schema } from "effect"
import { ephemeral, inventory } from "./event.js"
import { Pty } from "./pty.js"
import { NonNegativeInt, PositiveInt, optional } from "./schema.js"

export const State = Schema.Literals(["needs_you", "working", "quiet", "done", "stopped"]).annotate({
  identifier: "Terminals.State",
  description:
    "needs_you: the program rang and nobody has typed there since. working: it wrote something in the last seconds. quiet: it runs and says nothing. done: it ended well, or the shell waits for a command. stopped: it ended with an error, or is gone.",
})
export type State = typeof State.Type

/** A short name: letters, digits, dot, dash and underscore, kept in small letters. */
export const Name = Schema.String.check(Schema.isPattern(/^[a-z0-9][a-z0-9._-]{0,39}$/)).annotate({
  identifier: "Terminals.Name",
})
export type Name = typeof Name.Type

export interface TmuxRef extends Schema.Schema.Type<typeof TmuxRef> {}
export const TmuxRef = Schema.Struct({
  session: Schema.NonEmptyString,
  window: optional(Schema.NonEmptyString).annotate({ description: "A window's name, its number, or tmux's id (@3)" }),
  id: optional(Schema.NonEmptyString).annotate({
    description: "Kept with a short name that was given to one window by its id: that window, whatever it is called",
  }),
  since: optional(Schema.Finite).annotate({
    description: "When the tmux that gave the id was started. Another one gives the same ids to other windows",
  }),
}).annotate({ identifier: "Terminals.TmuxRef" })

/** Another machine as ssh takes it: `me@shop`, `shop:2222`, or a name out of the person's own ssh settings. */
export const Host = Schema.String.check(
  Schema.isPattern(/^(?:[A-Za-z0-9._][A-Za-z0-9._-]*@)?[A-Za-z0-9][A-Za-z0-9._-]*(?::\d{1,5})?$/, {
    message: "Another machine is written like me@my-server or me@my-server:2222",
  }),
).annotate({ identifier: "Terminals.Host" })

export interface Target extends Schema.Schema.Type<typeof Target> {}
/** What a name opens: a tmux window, a command, or a tmux window that the command starts when it is not there. */
export const Target = Schema.Struct({
  host: optional(Host).annotate({
    description:
      "By this computer's own ssh, only with a key. The session of tmux and the command are then that machine's",
  }),
  tmux: optional(TmuxRef),
  command: optional(Schema.NonEmptyString).annotate({ description: "Run by the person's own shell" }),
  cwd: optional(Schema.NonEmptyString),
}).annotate({ identifier: "Terminals.Target" })

export const Size = Schema.Struct({ cols: PositiveInt, rows: PositiveInt }).annotate({ identifier: "Terminals.Size" })
export type Size = typeof Size.Type

export interface Tile extends Schema.Schema.Type<typeof Tile> {}
export const Tile = Schema.Struct({
  key: Schema.String.annotate({ description: "Stays the same whether the terminal is open here or not" }),
  id: optional(Pty.ID).annotate({ description: "Only while it is open here" }),
  name: optional(Name),
  title: Schema.String,
  program: Schema.String,
  folder: Schema.String,
  state: State,
  stateAt: NonNegativeInt,
  lines: Schema.Array(Schema.String).annotate({ description: "The last lines on its screen, plain" }),
  cols: PositiveInt,
  rows: PositiveInt,
  tmux: optional(Schema.Struct({ session: Schema.String, window: Schema.String, index: NonNegativeInt })),
  lastSeq: optional(NonNegativeInt),
  exitCode: optional(Schema.Int),
  phones: Schema.Array(Schema.String).annotate({ description: "The phones that have it open now" }),
}).annotate({ identifier: "Terminals.Tile" })

export const Tmux = Schema.Literals(["ready", "missing", "unsupported"]).annotate({ identifier: "Terminals.Tmux" })
export type Tmux = typeof Tmux.Type

export interface List extends Schema.Schema.Type<typeof List> {}
export const List = Schema.Struct({ tmux: Tmux, terminals: Schema.Array(Tile) }).annotate({
  identifier: "Terminals.List",
})

export interface Named extends Schema.Schema.Type<typeof Named> {}
export const Named = Schema.Struct({
  name: Name,
  target: Target,
  last: optional(
    Schema.Struct({ state: State, at: Tile.fields.stateAt, exitCode: Tile.fields.exitCode, lines: Tile.fields.lines }),
  ).annotate({ description: "How it ended the last time, for some minutes, while it does not run" }),
}).annotate({ identifier: "Terminals.Named" })

export interface OpenInput extends Schema.Schema.Type<typeof OpenInput> {}
export const OpenInput = Schema.Struct({
  ...Target.fields,
  name: optional(Name),
  size: optional(Size),
}).annotate({ identifier: "Terminals.OpenInput", description: "A name, or what to open. Nothing: the person's shell" })

/** Bytes as base64, so a letter of more bytes is never torn. */
const Bytes = Schema.String

export interface TypeInput extends Schema.Schema.Type<typeof TypeInput> {}
export const TypeInput = Schema.Struct({
  viewer: Schema.NonEmptyString,
  n: PositiveInt.annotate({
    description:
      "Counts up per viewer, one request at a time; a number not above the last one taken in is not typed again",
  }),
  data: Bytes,
  ...Size.fields,
}).annotate({ identifier: "Terminals.TypeInput" })

export interface ResizeInput extends Schema.Schema.Type<typeof ResizeInput> {}
export const ResizeInput = Schema.Struct({ viewer: Schema.NonEmptyString, ...Size.fields }).annotate({
  identifier: "Terminals.ResizeInput",
})

const Screen = { seq: NonNegativeInt, cols: PositiveInt, rows: PositiveInt, checkpoint: Bytes }

export const StreamEvent = Schema.Union([
  Schema.Struct({ type: Schema.tag("pane"), terminal: Tile }),
  Schema.Struct({ type: Schema.tag("output"), seq: NonNegativeInt, data: Bytes }),
  Schema.Struct({ type: Schema.tag("state"), terminal: Tile }),
  Schema.Struct({ type: Schema.tag("reset"), ...Screen }),
  Schema.Struct({ type: Schema.tag("resize"), ...Screen }),
  Schema.Struct({ type: Schema.tag("exit"), terminal: Tile }),
]).annotate({ identifier: "Terminals.StreamEvent" })
export type StreamEvent = typeof StreamEvent.Type

/** Look at the list again. It names no terminal: every device hears events, one whose terminals are off as well. */
export const Changed = ephemeral({ type: "terminals.changed", schema: {} })
export const Event = { Changed, Definitions: inventory(Changed) }
