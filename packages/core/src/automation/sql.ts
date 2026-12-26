import { sql } from "drizzle-orm"
import { index, integer, primaryKey, real, sqliteTable, text } from "drizzle-orm/sqlite-core"
import type { Schema } from "effect"
import type { Automation } from "@openrho/schema/automation"
import type { Agent } from "@openrho/schema/agent"
import type { ProjectID } from "@openrho/schema/project-id"
import { Timestamps } from "../database/schema.sql.js"
import type { SessionMessage } from "../session/message.js"
import type { SessionSchema } from "../session/schema.js"

export const AutomationTable = sqliteTable(
  "automation",
  {
    id: text().$type<Automation.ID>().primaryKey(),
    project_id: text().$type<ProjectID>().notNull(),
    /** The Session that created it. No foreign key: deleting that Session keeps the automation. */
    session_id: text().$type<SessionSchema.ID>(),
    /** Where it runs, recorded at creation. */
    directory: text().notNull(),
    name: text().notNull(),
    trigger: text({ mode: "json" }).$type<Automation.Trigger>().notNull(),
    tz: text().notNull(),
    action: text({ mode: "json" }).$type<Automation.Action>().notNull(),
    status: text().$type<Automation.Status>().notNull().default("active"),
    next_due_at: integer(),
    expires_at: integer(),
    run_count: integer().notNull().default(0),
    failures: integer().notNull().default(0),
    last_run_at: integer(),
    /** The time the last run was due, kept so a late run can say which time it missed. */
    last_due_at: integer(),
    last_message_id: text().$type<SessionMessage.ID>(),
    last_outcome: text().$type<Automation.Outcome>(),
    last_output: text(),
    /** The loop leaves a due row alone until then, e.g. while its location has automations turned off. */
    retry_at: integer(),
    /** Code action state persisted across runs. */
    state: text({ mode: "json" }).$type<Schema.Json>(),
    /** The authorizing agent and resume point. No cursor before the first open; null means no replay. */
    event_position: text({ mode: "json" }).$type<{
      agent: Agent.ID
      cursor?: string | null
    }>(),
    /**
     * Its chat is moving to another computer or works there now: this row is held and cannot run or be resumed here,
     * whatever anyone presses. `was` is what it goes back to.
     */
    away: text({ mode: "json" }).$type<{ move: string; was: Automation.Status }>(),
    ...Timestamps,
  },
  (table) => [
    index("automation_project_idx").on(table.project_id),
    index("automation_session_idx").on(table.session_id),
    // Active watches have no due time; both they and timers belong in the scheduler's index.
    index("automation_active_idx").on(table.next_due_at).where(sql`${table.status} = 'active'`),
  ],
)

/** One row per run that was admitted. Kept after the automation's Session, so its history stays readable. */
export const AutomationRunTable = sqliteTable(
  "automation_run",
  {
    automation_id: text().$type<Automation.ID>().notNull(),
    /** The run number, the same one its prompt's message id ends with. */
    run: integer().notNull(),
    at: integer().notNull(),
    outcome: text().$type<Automation.Outcome>().notNull(),
    /** The Session it prompted, when it prompted one. */
    session_id: text().$type<SessionSchema.ID>(),
    /** The prompt or handoff whose answer is this run's usage. */
    message_id: text().$type<SessionMessage.ID>(),
    /** True once what the run spent is known. A run with no model call starts known, at nothing. */
    usage_known: integer({ mode: "boolean" }).notNull().default(false),
    tokens_input: integer().notNull().default(0),
    tokens_output: integer().notNull().default(0),
    tokens_reasoning: integer().notNull().default(0),
    tokens_cache_read: integer().notNull().default(0),
    tokens_cache_write: integer().notNull().default(0),
    cost: real().notNull().default(0),
    time_updated: integer().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.automation_id, table.run] }),
    index("automation_run_at_idx").on(table.automation_id, table.at),
    index("automation_run_unknown_idx")
      .on(table.automation_id)
      .where(sql`${table.usage_known} = 0`),
  ],
)
