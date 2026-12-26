import { SessionState } from "@openrho/schema/session-state"

interface Chat {
  readonly status: "approval" | "input" | "working" | "failed" | "done" | "ready"
  readonly outcome?: "succeeded" | "failed" | "interrupted"
  readonly messages: Parameters<typeof SessionState.fromMessages>[0]
  /** What the engine said when it listed the chat; read only while the chat's own messages are not loaded. */
  readonly listed?: SessionState.State
}

/** Cut off when the engine stopped, and still waiting for its person. */
export function cutOff(chat: Chat) {
  if (chat.outcome !== "failed" || chat.status === "working") return false

  if (chat.messages.length === 0) return chat.listed?.reason === "cut-off"

  return SessionState.fromMessages(chat.messages).error?.type === SessionState.CUT_OFF
}
