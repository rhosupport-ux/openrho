export * as Room from "./room.js"

import { Schema } from "effect"
import { Agent } from "./agent.js"
import { ephemeral } from "./event.js"
import { ascending } from "./identifier.js"
import { Model } from "./model.js"
import { Money } from "./money.js"
import { NonNegativeInt, optional, statics } from "./schema.js"
import { SessionID } from "./session-id.js"

/** A room: the person and several of their agents in one chat. Each agent works in a chat of its own. */
export const ID = Schema.String.check(Schema.isStartingWith("room_")).pipe(
  Schema.brand("Room.ID"),
  Schema.annotate({ identifier: "Room.ID" }),
  statics((schema) => ({ create: () => schema.make("room_" + ascending()) })),
)
export type ID = typeof ID.Type

export const MemberID = Schema.String.check(Schema.isStartingWith("mbr_")).pipe(
  Schema.brand("Room.MemberID"),
  Schema.annotate({ identifier: "Room.MemberID" }),
  statics((schema) => ({ create: () => schema.make("mbr_" + ascending()) })),
)
export type MemberID = typeof MemberID.Type

/** `cost` in dollars, left out when a model it used has no price: never shown as nothing then. */
export const Use = Schema.Struct({ tokens: NonNegativeInt, cost: optional(Money.USD) }).annotate({
  identifier: "Room.Use",
})
export interface Use extends Schema.Schema.Type<typeof Use> {}

export const Member = Schema.Struct({
  id: MemberID,
  /** What is written after the @. */
  name: Schema.String,
  agent: Agent.ID,
  model: optional(Model.Ref),
  /** Its own chat, where its work can be read. */
  sessionID: SessionID,
  state: Schema.Literals(["quiet", "working"]),
  used: Use,
}).annotate({ identifier: "Room.Member" })
export interface Member extends Schema.Schema.Type<typeof Member> {}

export const Info = Schema.Struct({
  id: ID,
  name: Schema.String,
  directory: Schema.String,
  members: Schema.Array(Member),
  /** "asks": the agents have answered each other for a while and the room waits for the person's "Go on?". */
  state: Schema.Literals(["quiet", "working", "asks", "stopped"]),
  /** Answers in a row without the person. */
  turns: NonNegativeInt,
  used: Use,
  time: Schema.Struct({ created: NonNegativeInt, updated: NonNegativeInt }),
}).annotate({ identifier: "Room.Info" })
export interface Info extends Schema.Schema.Type<typeof Info> {}

export const From = Schema.Union([
  Schema.Struct({ type: Schema.Literal("person") }),
  Schema.Struct({ type: Schema.Literal("member"), id: MemberID, name: Schema.String }),
  Schema.Struct({ type: Schema.Literal("room") }),
]).annotate({ identifier: "Room.From" })
export type From = typeof From.Type

/** How far a message came with one it called: its inbox has it, it stands in a turn, that turn has said something. */
export const Delivery = Schema.Literals(["sent", "delivered", "seen", "failed"]).annotate({
  identifier: "Room.Delivery",
})
export type Delivery = typeof Delivery.Type

export const Message = Schema.Struct({
  /** Grows by one in its room: the order everybody sees. */
  seq: NonNegativeInt,
  from: From,
  text: Schema.String,
  /** Who it called. */
  to: Schema.Array(MemberID),
  came: optional(Schema.Record(Schema.String, Delivery)),
  /** A line of the room itself. */
  note: optional(Schema.Literals(["joined", "left", "failed", "stopped", "asks"])),
  time: NonNegativeInt,
}).annotate({ identifier: "Room.Message" })
export interface Message extends Schema.Schema.Type<typeof Message> {}

export const NewMember = Schema.Struct({
  name: Schema.String,
  agent: Agent.ID,
  model: optional(Model.Ref),
}).annotate({ identifier: "Room.NewMember" })
export interface NewMember extends Schema.Schema.Type<typeof NewMember> {}

export const CreateInput = Schema.Struct({
  name: Schema.String,
  directory: Schema.String,
  members: Schema.Array(NewMember),
}).annotate({ identifier: "Room.CreateInput" })
export interface CreateInput extends Schema.Schema.Type<typeof CreateInput> {}

const Updated = ephemeral({ type: "room.updated", schema: { roomID: ID } })
export const Event = { Updated, Definitions: [Updated] }
