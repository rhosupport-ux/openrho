import type { SessionMessageAssistant } from "@openrho/client/promise"
import { Timeline } from "@openrho/session-ui/timeline/projection"

/** The text parts of a reply under the names their Listen bars have, so a paused reading goes on from that bar. */
export function textParts(message: SessionMessageAssistant) {
  return Timeline.contentEntries(message).flatMap((entry, index) =>
    entry.content.type === "text"
      ? [
          {
            key: entry.id,
            text: entry.content.text,
            over: index < message.content.length - 1 || !!message.time.completed,
          },
        ]
      : [],
  )
}
