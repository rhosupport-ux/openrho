import type { SessionMessageAssistantReasoning } from "@openrho/client/promise"

export type Thought = Pick<SessionMessageAssistantReasoning, "text" | "time">

export const spent = (thought: Thought) =>
  thought.time?.completed === undefined ? undefined : Math.max(0, thought.time.completed - thought.time.created)

/**
 * Whether a finished thought shows. One without text still does when it took a while: the model thought, and its maker
 * did not send it.
 */
export function thoughtShows(thought: Thought) {
  return !!thought.text.trim() || (spent(thought) ?? 0) >= 1000
}
