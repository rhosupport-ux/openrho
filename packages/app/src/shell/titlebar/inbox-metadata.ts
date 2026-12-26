import type { SessionInfo, SessionMetadata } from "@openrho/client/promise"
import { ForYou } from "@openrho/schema/for-you"

/**
 * A chat's metadata changed. The live store only keeps chats that are open, so the inbox's own list takes the new
 * record too: a For You card put up or taken down in any chat shows at once. A chat with a card that the list does not
 * hold (it is older than the page) is to be loaded.
 */
export function updateInboxMetadata(list: SessionInfo[] | undefined, sessionID: string, metadata: SessionMetadata) {
  if (!list?.some((session) => session.id === sessionID)) return { list, load: ForYou.metadataKey in metadata }

  return {
    list: list.map((session) => (session.id === sessionID ? { ...session, metadata } : session)),
    load: false,
  }
}
