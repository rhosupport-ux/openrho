import type { SessionMessageAssistantTool } from "@openrho/client/promise"
import { Automation } from "@openrho/schema/automation"
import { currentToolMetadata } from "@openrho/session-ui/message/tool-state"
import { toolName } from "@openrho/session-ui/timeline/facts"
import { Option, Schema } from "effect"

const Made = Schema.Struct({
  id: Schema.String,
  /** The chat it was made in; missing from cards made before chats could move. */
  sessionID: Schema.optional(Schema.String),
  name: Schema.String,
  trigger: Automation.Trigger,
  tz: Schema.String,
  status: Automation.Status,
  nextDueAt: Schema.optional(Schema.String),
  action: Schema.Struct({
    type: Schema.String,
    command: Schema.optional(Schema.String),
    to: Schema.optional(
      Schema.Struct({ subagent: Schema.optional(Schema.String), model: Schema.optional(Schema.String) }),
    ),
  }),
})

export type AutomationMade = typeof Made.Type

const decode = Schema.decodeUnknownOption(Schema.Struct({ automation: Made }))

/** The automation a finished call made, called directly or in a script. */
export function automationMade(tool: SessionMessageAssistantTool) {
  if (!["automation.create", "automation_create"].includes(toolName(tool.name))) return

  return Option.getOrUndefined(decode(currentToolMetadata(tool)))?.automation
}

const Asked = Schema.decodeUnknownOption(Schema.Struct({ keepRunning: Schema.Struct({ sessionID: Schema.String }) }))

/** The chat a person asked to keep running, called directly or in a script. Nothing has moved yet. */
export function keepRunningAsked(tool: SessionMessageAssistantTool) {
  if (!["automation.keep_running", "automation_keep_running"].includes(toolName(tool.name))) return

  return Option.getOrUndefined(Asked(currentToolMetadata(tool)))?.keepRunning.sessionID
}
