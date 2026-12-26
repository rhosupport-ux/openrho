export * as Guard from "./guard.js"

import { Schema } from "effect"
import { ephemeral, inventory } from "./event.js"
import { optional } from "./schema.js"
import { SessionID } from "./session-id.js"

/** How freely an agent works: "ask" before every change, "big" before the big things, "go" without asking. */
export const Mode = Schema.Literals(["ask", "big", "go"]).annotate({ identifier: "Guard.Mode" })
export type Mode = typeof Mode.Type

/** What "go" still asks for while it has no end, unless the person ticked it. */
export const Still = Schema.Literals(["money", "live", "wipe", "send"]).annotate({ identifier: "Guard.Still" })
export type Still = typeof Still.Type

/** What a person chose, for one chat or for everything. */
export const Choice = Schema.Struct({
  mode: Mode,
  /** When "go" ends by itself, in milliseconds since 1970. */
  until: Schema.Finite.pipe(optional),
  /** What "go" without an end may do unasked, too. A chat that follows another one's words is held to it as well. */
  allow: Schema.Array(Still).pipe(optional),
}).annotate({ identifier: "Guard.Choice" })
export interface Choice extends Schema.Schema.Type<typeof Choice> {}

export const State = Schema.Struct({
  /** What holds now. */
  now: Choice,
  /** Where it comes from: this chat's own choice or the one for everything. */
  from: Schema.Literals(["chat", "everything"]),
  /** Nobody has chosen on this computer yet: the recommended one holds. */
  chosen: Schema.Boolean,
}).annotate({ identifier: "Guard.State" })
export interface State extends Schema.Schema.Type<typeof State> {}

export const Kind = Schema.Literals([
  "change",
  "delete",
  "wipe",
  "overwrite",
  "send",
  "publish",
  "money",
  "secret",
  "install",
  "system",
  "rules",
  "server",
  "connector",
  "hidden",
  "big",
]).annotate({ identifier: "Guard.Kind" })
export type Kind = typeof Kind.Type

export const Scope = Schema.Literals(["chat", "folder", "server", "connector", "everywhere"]).annotate({
  identifier: "Guard.Scope",
})
export type Scope = typeof Scope.Type

export const Level = Schema.Literals(["look", "change"]).annotate({ identifier: "Guard.Level" })
export type Level = typeof Level.Type

/** What a paid tool makes, as one word the card has its own sentence for. */
const MAKES = Schema.Literals(["picture", "video", "part", "voice", "transcript"])

/**
 * A big job, before it starts: how many helpers or pieces it will use, what that costs, and which purse pays. Every
 * field is a fact the engine has; a price nobody knows is left out, never guessed.
 */
export const Big = Schema.Struct({
  /** How many helpers it starts. Absent when a loop decides the number while it runs. */
  helpers: Schema.Finite.pipe(optional),
  /** The helpers' number is not known before it runs: a loop decides it. */
  loop: Schema.Boolean.pipe(optional),
  /** The model the helpers run on, as `providerID/modelID`, where the job names one. */
  model: Schema.String.pipe(optional),
  /** What a paid tool makes: a picture, a video, a 3D part, a voice or a transcript. */
  makes: MAKES.pipe(optional),
  /** How many pieces it makes. Absent when a loop decides the number while it runs. */
  pieces: Schema.Finite.pipe(optional),
  /** The other kinds of paid piece, when the job makes more than one kind. */
  also: Schema.Array(
    Schema.Struct({
      makes: MAKES,
      /** How many of this kind. Absent when a loop decides the number while it runs. */
      pieces: Schema.Finite.pipe(optional),
    }),
  ).pipe(optional),
  /** What the whole job costs in dollars, when every part of it has a price. */
  price: Schema.Finite.pipe(optional),
  /** Some of it has no price, so `price` is the least it costs. */
  atLeast: Schema.Boolean.pipe(optional),
  /** Which purse pays: the plan, RHOBEAR credit, the person's own key, or nothing on this computer. */
  purse: Schema.Literals(["plan", "credit", "key", "local"]).pipe(optional),
  /** With `credit`: the plan pays until it is used up, then the credit, and nobody can say how far that gets. */
  planFirst: Schema.Boolean.pipe(optional),
  /** The provider of the person's own key, for "your own key at ...". */
  provider: Schema.String.pipe(optional),
  /** What is left in the purse: dollars, calls or plan credits. */
  left: Schema.Finite.pipe(optional),
  /** What `left` counts. */
  unit: Schema.Literals(["dollars", "calls", "credits"]).pipe(optional),
  /** How many calls the plan has in all, for "5,000 calls in your plan". */
  calls: Schema.Finite.pipe(optional),
  /** The job is a Code Mode script, so the paid calls it makes are the ones this card showed. */
  script: Schema.Boolean.pipe(optional),
  /** The run of the Code Mode script that makes this paid call: a yes to that script is a yes to it. */
  run: Schema.String.pipe(optional),
}).annotate({ identifier: "Guard.Big" })
export interface Big extends Schema.Schema.Type<typeof Big> {}

/** A big job that may spend dollars: RHOBEAR credit pays it, or nobody knows who pays. It is asked each time. */
export const spends = (big: Big | undefined) => big?.purse === undefined || big.purse === "credit"

/**
 * Whether a yes may hold for the chat: never where dollars may be spent. On the person's own key or computer the card
 * must also have said the whole price. A job without one is the plan's only on an account with no credit to spend.
 */
export const holds = (big: Big | undefined) =>
  !spends(big) && (big?.purse === "plan" || (big?.price !== undefined && big.atLeast !== true))

/** One big thing a request would do. */
export const Finding = Schema.Struct({
  kind: Kind,
  /** Which sentence the card says, such as `delete.many`. */
  say: Schema.String,
  /** The same in English, for a client that has no sentence for `say`: "delete a whole folder". */
  title: Schema.String,
  /** What it is done to: a path, a branch, a server, an address. */
  target: Schema.String.pipe(optional),
  /** How many files, where they were counted. */
  count: Schema.Finite.pipe(optional),
  undo: Schema.Literals(["yes", "no", "unknown"]),
  /** What a yes covers; two findings with one key are the same thing. */
  key: Schema.String,
  /** Exactly what "Always" allows, in the words of the command. */
  allows: Schema.String,
  /** Where "Always" may hold. Empty: this is only ever allowed once or in this chat. */
  always: Schema.Array(Scope),
  /** Another computer: whether this only looks. */
  level: Level.pipe(optional),
  /** The account on the other computer, where it is named. */
  user: Schema.String.pipe(optional),
  /** People use this server right now. */
  live: Schema.Boolean.pipe(optional),
  /** What a big job will use, what it costs and which purse pays; only on a finding of kind `big`. */
  big: Big.pipe(optional),
}).annotate({ identifier: "Guard.Finding" })
export interface Finding extends Schema.Schema.Type<typeof Finding> {}

/** One of the person's own private things a request would bring into the chat, and whose model would then read it. */
export const Private = Schema.Struct({
  what: Schema.Literals(["mail", "keys", "server"]),
  /** The account, the file or the server it is. */
  target: Schema.String.pipe(optional),
  /** The model and the provider that runs it, named as a person reads them. */
  model: Schema.String,
  provider: Schema.String,
}).annotate({ identifier: "Guard.Private" })
export interface Private extends Schema.Schema.Type<typeof Private> {}

/** What the question card reads, under `guard` in a permission request's metadata. */
export const Question = Schema.Struct({
  mode: Mode,
  findings: Schema.Array(Finding),
  /** Where "Always" may hold for all of it. Empty: only once or in this chat. */
  always: Schema.Array(Scope),
  command: Schema.String.pipe(optional),
  why: Schema.String.pipe(optional),
  folder: Schema.String,
  asked: Schema.Finite,
  /** Set the first time in a chat that this model maker would read one of the person's own private things. */
  private: Private.pipe(optional),
}).annotate({ identifier: "Guard.Question" })
export interface Question extends Schema.Schema.Type<typeof Question> {}

/** One standing yes. */
export const Grant = Schema.Struct({
  id: Schema.String,
  key: Schema.String,
  kind: Kind,
  allows: Schema.String,
  scope: Scope,
  level: Level.pipe(optional),
  sessionID: SessionID.pipe(optional),
  folder: Schema.String.pipe(optional),
  target: Schema.String.pipe(optional),
  agent: Schema.String.pipe(optional),
  created: Schema.Finite,
  used: Schema.Finite.pipe(optional),
}).annotate({ identifier: "Guard.Grant" })
export interface Grant extends Schema.Schema.Type<typeof Grant> {}

/**
 * What a question was about, kept for the record. It says a file, a server, a branch or a tool by name and never how
 * it was asked: a command can hold a key, and this list is kept, so it holds no command and no key's value.
 */
export const Asked = Schema.Struct({
  kind: Kind,
  say: Schema.String,
  title: Schema.String,
  target: Schema.String.pipe(optional),
  level: Level.pipe(optional),
}).annotate({ identifier: "Guard.Asked" })
export interface Asked extends Schema.Schema.Type<typeof Asked> {}

/** A question a person answered, as they answered it. The last two hundred are kept, beside the standing yeses. */
export const Answered = Schema.Struct({
  id: Schema.String,
  /** When it was asked. */
  asked: Schema.Finite,
  /** When it was answered. */
  at: Schema.Finite,
  reply: Schema.Literals(["once", "always", "reject"]),
  scope: Scope.pipe(optional),
  level: Level.pipe(optional),
  agent: Schema.String.pipe(optional),
  folder: Schema.String.pipe(optional),
  findings: Schema.Array(Asked),
}).annotate({ identifier: "Guard.Answered" })
export interface Answered extends Schema.Schema.Type<typeof Answered> {}

/** Something a folder's own settings would start or decide by themselves. */
export const FolderItem = Schema.Struct({
  kind: Schema.Literals(["connector", "plugin", "command", "program", "provider", "setting"]),
  name: Schema.String,
  /** The line that would run, or the address it would talk to. */
  text: Schema.String,
  file: Schema.String,
}).annotate({ identifier: "Guard.FolderItem" })
export interface FolderItem extends Schema.Schema.Type<typeof FolderItem> {}

/** A folder whose own settings wait for a person's yes, or have it. */
export const Folder = Schema.Struct({
  folder: Schema.String,
  /** What exactly was shown. When the folder's settings change, it is another one and the question comes again. */
  mark: Schema.String,
  state: Schema.Literals(["waits", "yes", "no"]),
  items: Schema.Array(FolderItem),
}).annotate({ identifier: "Guard.Folder" })
export interface Folder extends Schema.Schema.Type<typeof Folder> {}

/** The choice, a standing yes or a server's mark changed. */
const Updated = ephemeral({ type: "guard.updated", schema: { sessionID: SessionID.pipe(optional) } })
export const Event = { Updated, Definitions: inventory(Updated) }

/** What a person answers beside yes and no: where a yes holds, and for another computer how far it goes. */
export const Answer = Schema.Struct({
  scope: Scope.pipe(optional),
  level: Level.pipe(optional),
}).annotate({ identifier: "Guard.Answer" })
export interface Answer extends Schema.Schema.Type<typeof Answer> {}
