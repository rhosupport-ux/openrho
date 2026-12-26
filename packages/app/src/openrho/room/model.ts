import type { RoomListOutput, RoomMessagesOutput } from "@openrho/client/promise"

export type Room = RoomListOutput[number]
export type Member = Room["members"][number]
export type Message = RoomMessagesOutput[number]
export type Delivery = NonNullable<Message["came"]>[string]

/** The same rule as the engine's: a name after an @ that no letter, digit, dot or second @ stands before. */
const MENTION = /(?<![\p{L}\p{N}_.@-])@([\p{L}\p{N}_-]+)/gu
const TYPING = /(?<![\p{L}\p{N}_.@-])@([\p{L}\p{N}_-]*)$/u

/** The names to offer at the caret, or nothing when no name is being typed there. */
export function mentionAt(text: string, caret: number, names: readonly string[]) {
  const found = TYPING.exec(text.slice(0, caret))
  if (!found) return undefined
  const typed = found[1].toLowerCase()
  const matches = [...names, "all"].filter((name) => name.toLowerCase().startsWith(typed))
  return matches.length ? { from: found.index, matches } : undefined
}

export function complete(text: string, caret: number, from: number, name: string) {
  const rest = text.slice(caret)
  const head = `${text.slice(0, from)}@${name} `
  return { text: head + rest.replace(/^ /, ""), caret: head.length }
}

/** Whom the words would call. */
export function calls(text: string, names: readonly string[]) {
  const named = new Set([...text.matchAll(MENTION)].map((match) => match[1].toLowerCase()))
  return names.filter((name) => named.has("all") || named.has(name.toLowerCase()))
}

export function usedWords(used: { tokens: number; cost?: number }, locale: string) {
  const tokens = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 0 }).format(used.tokens)
  if (used.cost === undefined) return { tokens }
  if (used.cost > 0 && used.cost < 0.01) return { tokens, cost: "<$0.01" }
  return {
    tokens,
    cost: new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(used.cost),
  }
}

const ORDER = ["failed", "seen", "delivered", "sent"] as const

/** "Seen by Builder", "Sent to Checker": the members that stand at each step. Members who left are not told of. */
export function delivery(came: Record<string, Delivery> | undefined, members: readonly { id: string; name: string }[]) {
  if (!came) return []
  return ORDER.flatMap((state) => {
    const names = members.filter((member) => came[member.id] === state).map((member) => member.name)
    return names.length ? [{ state, names }] : []
  })
}
