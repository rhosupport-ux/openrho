import { createSignal } from "solid-js"
import { Session } from "@openrho/schema/session"
import type { Prompt } from "@/composer/state"
import { withOffsets } from "@/composer/prompt-parts"

/** The chat a message is for. */
export type ToldChat = { readonly id: string; readonly title: string }

const [asked, setAsked] = createSignal<{ readonly sessionID: string; readonly to: ToldChat }>()

/**
 * "Write to another chat" of a chat's menu, until that chat's message box has taken it. The box gets the first words
 * and the other chat's name; the person writes the rest, and the chat passes it on (`core/src/session/letter.ts`).
 */
export const tellChat = { asked, ask: setAsked }

/**
 * The box's words, addressed to another chat. What was typed already becomes the message, and a second choice takes
 * the place of the first. `words` has the chat's name where `{{chat}}` stands.
 */
export function addressed(prompt: Prompt, to: ToldChat, words: string): Prompt {
  const [before = "", after = ""] = words.split("{{chat}}")
  const [first, chat, rest] = prompt
  const again = first?.type === "text" && first.content === before && chat?.type === "session"
  const kept = again ? prompt.slice(2) : prompt
  const typed =
    again && rest?.type === "text" && rest.content.startsWith(after) ? rest.content.slice(after.length) : undefined
  const [head, ...others] = kept
  const text = typed ?? (head?.type === "text" ? head.content : "")

  return withOffsets([
    { type: "text", content: before, start: 0, end: 0 },
    { type: "session", id: Session.ID.make(to.id), content: `@${to.title}`, start: 0, end: 0 },
    { type: "text", content: `${after}${text}`, start: 0, end: 0 },
    ...(head?.type === "text" ? others : kept),
  ])
}
