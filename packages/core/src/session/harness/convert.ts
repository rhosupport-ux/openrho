export * as HarnessConvert from "./convert.js"

import { createHash } from "node:crypto"
import { DateTime } from "effect"
import { Agent } from "@opencode/schema/agent"
import { Location } from "@opencode/schema/location"
import { Model } from "@opencode/schema/model"
import { Money } from "@opencode/schema/money"
import { Project } from "@opencode/schema/project"
import { Provider } from "@opencode/schema/provider"
import { Session } from "@opencode/schema/session"
import { SessionMessage } from "@opencode/schema/session-message"
import type { SessionTransfer } from "@opencode/schema/session-transfer"
import { Harness } from "./harness.js"

export interface Origin {
  /** The transcript file this history came from. */
  readonly file: string
  /** The file was written within the live window at import time. */
  readonly live: boolean
  /** The transcript file's last write. */
  readonly lastActiveAt: number
  readonly importedAt: number
}

/**
 * Turns a parsed harness transcript into `SessionTransfer.Data`, the payload
 * `SessionTransfer.import` lands in rho's own store. Ids are derived from the
 * source session, so importing the same file twice conflicts and is skipped
 * instead of duplicating. Origin is marked in `metadata.harness`.
 */
export function toTransferData(
  parsed: Harness.Transcript,
  location: Location.Ref,
  origin: Origin,
): SessionTransfer.Data {
  const digest = createHash("sha256").update(`${parsed.harness}:${parsed.externalID}`).digest("hex").slice(0, 32)
  const agent = Agent.ID.make(parsed.harness === "claude" ? "claude-code" : "codex")
  const providerID = Provider.ID.make(parsed.harness === "claude" ? "anthropic" : "openai")
  const modelRef = (model: string | undefined) =>
    Model.Ref.make({ providerID, id: Model.ID.make(model ?? "unknown") })

  const messages: SessionMessage.Info[] = parsed.messages.map((message, index) => {
    const id = SessionMessage.ID.make(`msg_import_${digest}_${index + 1}`)
    if (message.role === "user")
      return { id, type: "user", text: message.text, time: { created: DateTime.makeUnsafe(message.at) } }
    return {
      id,
      type: "assistant",
      agent,
      model: modelRef(message.model),
      content: message.parts.map((part) => partOf(part)),
      time: {
        created: DateTime.makeUnsafe(message.at),
        // SessionTransfer imports only settled messages; every imported turn settled in its own harness.
        completed: DateTime.makeUnsafe(message.completedAt),
      },
    }
  })

  const lastAssistant = parsed.messages.findLast((message) => message.role === "assistant")
  const info: Session.Info = {
    id: Session.ID.make(`ses_import_${digest}`),
    // transfer.import resolves the real project from the location; Info requires some value here.
    projectID: Project.ID.global,
    title: parsed.title,
    agent,
    model: lastAssistant?.role === "assistant" ? modelRef(lastAssistant.model) : undefined,
    cost: Money.USD.zero,
    tokens: parsed.tokens,
    time: {
      created: DateTime.makeUnsafe(parsed.createdAt ?? origin.importedAt),
      updated: DateTime.makeUnsafe(parsed.lastActiveAt ?? origin.importedAt),
    },
    location,
    metadata: {
      harness: {
        name: parsed.harness,
        id: parsed.externalID,
        file: origin.file,
        live: origin.live,
        lastActiveAt: origin.lastActiveAt,
        importedAt: origin.importedAt,
      },
    },
  }
  return { info, messages }
}

const partOf = (part: Harness.Part): SessionMessage.AssistantContent => {
  if (part.type === "text") return { type: "text", text: part.text }
  if (part.type === "reasoning") return { type: "reasoning", text: part.text }
  const failure = part.isError ? new Error(part.output ?? "Tool execution failed") : undefined
  return {
    type: "tool",
    id: part.id,
    name: part.name,
    executed: part.completedAt === undefined ? undefined : true,
    state: failure
      ? {
          status: "error",
          input: part.input,
          error: { type: "ToolError", message: failure.message },
          ...(part.output === undefined ? {} : { content: [{ type: "text", text: part.output }] }),
        }
      : part.completedAt === undefined
        ? { status: "running", input: part.input, metadata: {} }
        : { status: "completed", input: part.input, content: [{ type: "text", text: part.output ?? "" }] },
    time: {
      created: DateTime.makeUnsafe(part.at),
      ...(part.completedAt === undefined ? {} : { ran: DateTime.makeUnsafe(part.at), completed: DateTime.makeUnsafe(part.completedAt) }),
    },
  }
}
