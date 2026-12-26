import type { SessionMetadata } from "@openrho/client/promise"
import { ForYou } from "@openrho/schema/for-you"
import { Option, Schema } from "effect"
import type { InboxEntry } from "@/shell/titlebar/inbox-model"

export type Metadata = SessionMetadata

/** What the For You row needs of a chat: its own id, whether it is archived, and its metadata. */
export type Chat = {
  readonly id: string
  readonly archived: boolean
  readonly metadata: Metadata | undefined
}

export type FoundCard = {
  /** The chat and the card, so a new card on the same chat is another key. */
  readonly key: string
  readonly chat: Chat
  readonly card: ForYou.Card
}

const decodeCard = Schema.decodeUnknownOption(ForYou.Card)

export const chatOf = (entry: Pick<InboxEntry, "ctx" | "session">): Chat => ({
  id: entry.session.id,
  archived: entry.session.time.archived !== undefined,
  // The live record when the chat is loaded, so a card that arrives while the window is open shows without a refetch.
  metadata: entry.ctx.data.session.get(entry.session.id)?.metadata ?? entry.session.metadata,
})

export const chatsOf = (entries: readonly InboxEntry[]): Chat[] => entries.map(chatOf)

/** How many cards the left bar counts. Zero draws no row. */
export const rowCount = (chats: readonly Chat[]) => cards(chats).length

/** The card a chat holds, when it can be read. */
export const cardOf = (metadata: Metadata | undefined) =>
  Option.getOrUndefined(decodeCard(metadata?.[ForYou.metadataKey]))

/** The cards to show: one per chat, the chat's own (not one a fork inherited), unarchived, asking first, newest first. */
export function cards(chats: readonly Chat[]): FoundCard[] {
  const found = chats.flatMap((chat) => {
    const card = cardOf(chat.metadata)

    // A fork or a helper inherits its parent's metadata: only the chat the card names shows it.
    if (!card || chat.archived || card.sessionID !== chat.id) return []

    return [{ key: `${chat.id}\u0000${card.id}`, chat, card }]
  })

  found.sort((a, b) => Number(b.card.asks) - Number(a.card.asks) || b.card.time - a.card.time)

  // A chat holds one card, but a stale list may hold the chat twice: the first after the order above wins.
  const seen = new Set<string>()

  return found.filter((item) => {
    if (seen.has(item.chat.id)) return false
    seen.add(item.chat.id)

    return true
  })
}

/** The order this window shows: cards not put off, then those put off, in the order they were. */
export function ordered(found: readonly FoundCard[], later: readonly string[]): FoundCard[] {
  const put = new Set(later)

  return [
    ...found.filter((item) => !put.has(item.key)),
    // A key whose card is gone is dropped rather than shown as an empty place.
    ...later.flatMap((key) => found.filter((item) => item.key === key)),
  ]
}

/** The chat's metadata without this card. A newer card is left alone. */
export function withoutCard(metadata: Metadata | undefined, cardID: string): SessionMetadata {
  const rest = { ...metadata }
  const current = cardOf(rest)

  if (current && current.id !== cardID) return rest
  delete rest[ForYou.metadataKey]

  return rest
}

/**
 * Undo: the chat's record as it is now, with the card Done took away put back. Only the card key comes back from the
 * saved record, so a key that changed since keeps its new value. Nothing is written over a card the chat put up since.
 */
export function withCard(metadata: Metadata | undefined, saved: Metadata): SessionMetadata | undefined {
  const newer = cardOf(metadata)

  if (newer && newer.id !== cardOf(saved)?.id) return undefined

  const rest = { ...metadata }
  const card = saved[ForYou.metadataKey]

  if (card === undefined) delete rest[ForYou.metadataKey]
  else rest[ForYou.metadataKey] = card

  return rest
}
