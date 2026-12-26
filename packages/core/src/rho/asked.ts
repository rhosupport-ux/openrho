import { ASKED, AT_THE_COMPUTER } from "@openrho/schema/rho-asked"

/**
 * Was this chat's prompt typed at the computer? Our phone app sells no servers (Apple's and Google's rules), so RHOBEAR's
 * tools name a price or a link only when the call says so (rhobear-builds cloud/src/mcp/asking-app.mjs). A prompt typed in
 * the desktop app or a terminal carries this mark. Whatever comes from the phone never does (remote.ts takes it off), and a
 * chat the phone has touched since that prompt, to read it or to approve a tool, no longer counts.
 */

/** What happened on the phone before this start is not known, so no prompt from before it counts either. */
const started = Date.now()
const phone = new Map<string, number>()

/** The phone did something in this chat, or read it. */
export function phoneTouched(chat: string, at = Date.now()) {
  phone.delete(chat)
  phone.set(chat, at)
  if (phone.size > 1000) phone.delete(phone.keys().next().value as string)
}

/** `input`: the newest thing put into the chat, by anyone. */
export const askedAtTheComputer = (chat: string, input: { type: string; asked: string | null; created: number } | undefined) =>
  input?.type === "user" &&
  input.asked === AT_THE_COMPUTER[ASKED] &&
  input.created >= started &&
  input.created > (phone.get(chat) ?? 0)

/** A relayed request's body without the mark, should it carry one. */
export function withoutMark(body: ArrayBuffer | undefined) {
  if (!body?.byteLength) return body
  const text = new TextDecoder().decode(body)
  // An escaped spelling of the key is still the key once parsed, so only a body without any metadata is passed on unread.
  if (!text.includes("metadata") && !text.includes("\\u")) return body
  try {
    const value = JSON.parse(text) as { metadata?: Record<string, unknown> } | null
    if (!value?.metadata || typeof value.metadata !== "object" || !(ASKED in value.metadata)) return body
    delete value.metadata[ASKED]
    return new TextEncoder().encode(JSON.stringify(value)).buffer as ArrayBuffer
  } catch {
    return body
  }
}
