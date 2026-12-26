import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core"
import type { QuestionList } from "@openrho/schema/question-list"
import { Timestamps } from "../database/schema.sql.js"
import type { SessionSchema } from "../session/schema.js"
import { SessionTable } from "../session/sql.js"

export const QuestionTable = sqliteTable(
  "question",
  {
    id: text().$type<QuestionList.ID>().primaryKey(),
    revision: integer().notNull().default(0),
    state: text().$type<QuestionList.State>().notNull(),
    by: text().$type<QuestionList.By>().notNull(),
    /** The chat the person opens and writes in: for a helper's question the chat it works for. */
    session_id: text()
      .$type<SessionSchema.ID>()
      .references(() => SessionTable.id, { onDelete: "cascade" }),
    /** The card it stands on, and its place there. */
    source: text(),
    part: integer().notNull().default(0),
    words: text().notNull(),
    /** The words without case and extra space: the same question of the same chat is one row. */
    words_key: text().notNull(),
    why: text(),
    advice: text(),
    choices: text({ mode: "json" }).$type<QuestionList.Choice[]>(),
    multiple: integer({ mode: "boolean" }).notNull().default(false),
    here: integer({ mode: "boolean" }).notNull().default(true),
    answer: text({ mode: "json" }).$type<string[]>(),
    answered_by: text().$type<SessionSchema.ID>(),
    time_asked: integer().notNull(),
    time_answered: integer(),
    ...Timestamps,
  },
  (table) => [
    uniqueIndex("question_session_words_idx").on(table.session_id, table.words_key),
    index("question_source_idx").on(table.source),
    index("question_state_idx").on(table.state),
  ],
)
