export * as QuestionList from "./question-list.js"

import { Schema } from "effect"
import { ephemeral, inventory } from "./event.js"
import { ascending } from "./identifier.js"
import { NonNegativeInt, optional, statics } from "./schema.js"
import { SessionID } from "./session-id.js"

/** The one list of questions: what the chats ask the person, and what the person asks the agents. */
export const ID = Schema.String.check(Schema.isStartingWith("que_")).pipe(
  Schema.brand("QuestionList.ID"),
  Schema.annotate({ identifier: "QuestionList.ID" }),
  statics((schema) => ({ create: () => schema.make("que_" + ascending()) })),
)
export type ID = typeof ID.Type

/**
 * `open`: nobody answered. `saved`: answered, and still here because the chat has not got it, for example while another
 * question of the same card is open. `done`: the asker has the answer, or the chat went on without one.
 */
export const State = Schema.Literals(["open", "saved", "done"]).annotate({ identifier: "QuestionList.State" })
export type State = typeof State.Type

export const By = Schema.Literals(["chat", "person"]).annotate({ identifier: "QuestionList.By" })
export type By = typeof By.Type

export interface Choice extends Schema.Schema.Type<typeof Choice> {}
export const Choice = Schema.Struct({
  label: Schema.String,
  detail: optional(Schema.String),
}).annotate({ identifier: "QuestionList.Choice" })

/** What was chosen, by its label, or the person's own words. More than one only where `multiple` is set. */
export const Answer = Schema.Array(Schema.String).annotate({ identifier: "QuestionList.Answer" })
export type Answer = typeof Answer.Type

export interface Row extends Schema.Schema.Type<typeof Row> {}
export const Row = Schema.Struct({
  id: ID,
  /** Goes up with every change. An answer names the one it was given to. */
  revision: NonNegativeInt,
  state: State,
  by: By,
  /** The chat that asks. Not on the person's own questions. */
  sessionID: optional(SessionID),
  title: optional(Schema.String).annotate({ description: "The chat's name" }),
  directory: optional(Schema.String).annotate({ description: "The folder the chat works in" }),
  words: Schema.String,
  why: optional(Schema.String),
  /** The label of the choice the agent recommends. */
  advice: optional(Schema.String),
  choices: optional(Schema.Array(Choice)),
  multiple: Schema.Boolean,
  /** Whether it takes other words than its choices. What can't be answered here takes none. */
  ownWords: Schema.Boolean,
  /**
   * Whether it can be answered in the list. The engine decides: a yes to a command or a payment, a sign-in and
   * anything secret are answered in their chat, and an answer from here is refused.
   */
  here: Schema.Boolean,
  /** Questions of one card have the same group: their chat goes on when none of them is open any more. */
  group: optional(Schema.String),
  /** Left out when the answer was given in the chat's own words, or was a secret. */
  answer: optional(Answer),
  /** The chat that answered one of the person's own questions. */
  answeredBy: optional(Schema.Struct({ sessionID: SessionID, title: optional(Schema.String) })),
  time: Schema.Struct({
    asked: Schema.Finite,
    changed: Schema.Finite,
    answered: optional(Schema.Finite),
  }),
}).annotate({ identifier: "QuestionList.Row" })

/** Says that something in the list changed, and none of its words: the list holds those of every chat. */
const Updated = ephemeral({ type: "question.updated", schema: {} })
export const Event = { Updated, Definitions: inventory(Updated) }
