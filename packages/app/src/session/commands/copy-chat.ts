import type { SessionMessageInfo, SessionMessageUser } from "@openrho/client/promise"
import { attached } from "@openrho/session-ui/message-file"
import { getFilename, getFilenameTruncated } from "@openrho/util/path"
import type { ServerApi } from "@/runtime/server/api"
import { formatQuoteComment, readPromptPresentation, type PromptComment } from "@/composer/comment-note"
import { messageFrom } from "@/openrho/chat-family"
import { parseVoiceDelegation } from "@/session/timeline/voice-delegation"
import { fetchSessionExport } from "./export"

/** The words the clipboard uses for who spoke and what the chat shows. */
export type SessionChatLabels = {
  you: string
  agent: (id: string) => string
  /** Names the chat a letter came from, as the chat shows it above the letter. */
  from: (name: string) => string
  /** Names a file the chat shows as an attachment, without its path. Without one, the copy shows the name alone. */
  attachment?: (name: string) => string
}

/** One turn as the clipboard holds it: a bold line naming the speaker, then their words. */
function turn(speaker: string, text: string) {
  return `**${speaker}**\n\n${text}`
}

/** A comment as the chat shows it: what was commented on, quoted, above the person's own words. */
function commentMarkdown(comment: PromptComment) {
  if (comment.type === "quote") return formatQuoteComment(comment)

  if (comment.type === "note") {
    const reference = comment.title?.trim() || comment.label

    return [reference && `> ${reference}`, comment.comment.trim()].filter(Boolean).join("\n\n")
  }

  const selection = comment.selection

  const range = !selection
    ? ""
    : selection.startLine === selection.endLine
      ? `:${selection.startLine}`
      : `:${selection.startLine}-${selection.endLine}`

  // The chat shows the file's name, not where it lives; the path is the person's own machine.
  return [`> \`${getFilenameTruncated(comment.path, 40)}${range}\``, comment.comment.trim()]
    .filter(Boolean)
    .join("\n\n")
}

/** What the chat shows of a prompt: the person's words, the files it shows as cards, and their comments. */
function promptMarkdown(message: SessionMessageUser, labels: SessionChatLabels) {
  const value = readPromptPresentation(message.metadata)
  const voice = parseVoiceDelegation(value?.displayText ?? message.text)
  const shown = voice ? (voice.framing ?? voice.instruction) : (value?.displayText ?? message.text)

  // A file attached by path and a pasted image both show as a card named after the file; the copy names each
  // the same way, never the path behind the card.
  const attachments = [
    ...(value?.attachments ?? []).map((file) => file.name),
    ...(message.files ?? []).filter(attached).map((file) => getFilename(file.name)),
  ]

  return [
    shown.trim(),
    ...attachments.map((name) => labels.attachment?.(name) ?? name),
    ...(value?.comments ?? []).map(commentMarkdown),
  ]
    .filter(Boolean)
    .join("\n\n")
}

/**
 * The whole chat as Markdown, each turn headed by who spoke. Only what the chat shows goes in: the person's words
 * and attachment names, and the answers. Tool calls, thinking, system text, shells and compactions are left out,
 * and an answer with no words makes no turn.
 */
export function sessionChatMarkdown(messages: readonly SessionMessageInfo[], labels: SessionChatLabels) {
  const turns: Array<{ speaker: string; text: string }> = []
  // One answer's steps follow one heading, as the chat shows them as one turn; a prompt or a shell ends the answer.
  let answering = false

  for (const message of messages) {
    if (message.type === "user") {
      answering = false
      const text = promptMarkdown(message, labels)
      const from = messageFrom(message.metadata)

      // A letter is not the person's words: the chat shows whose words they are, and the copy says the same.
      if (text) turns.push({ speaker: from ? labels.from(from.title) : labels.you, text })
      continue
    }

    if (message.type === "shell") {
      // The chat starts a new turn at a shell, so the answer after it gets its own heading.
      answering = false
      continue
    }

    if (message.type !== "assistant") continue

    const text = message.content
      .flatMap((part) => (part.type === "text" ? [part.text.trim()] : []))
      .filter(Boolean)
      .join("\n\n")

    if (!text) continue

    const speaker = labels.agent(message.agent)
    const last = turns.at(-1)

    if (answering && last?.speaker === speaker) last.text += `\n\n${text}`
    else {
      turns.push({ speaker, text })
      answering = true
    }
  }

  return turns.map(({ speaker, text }) => turn(speaker, text)).join("\n\n")
}

/** Every message of the session, oldest first, as `sessionChatMarkdown` writes it. A long chat pages in whole. */
export async function fetchSessionChatMarkdown(input: {
  sessionID: string
  api: Pick<ServerApi, "session" | "message">
  labels: SessionChatLabels
  signal?: AbortSignal
}) {
  const exported = await fetchSessionExport({
    sessionID: input.sessionID,
    api: input.api,
    signal: input.signal,
    // The copy reads only words, so stored images and files stay refs instead of arriving as bytes.
    media: "refs",
  })

  // A staged rewind hides everything from its boundary on; the copy shows what the chat shows.
  const revert = exported.info.revert?.messageID
  const messages = revert ? exported.messages.filter((message) => message.id < revert) : exported.messages

  // Nothing to say is no text at all: the caller must not write an empty string over what was copied before.
  return sessionChatMarkdown(messages, input.labels) || undefined
}

/** How a copy ended: the operation decides, the caller says it in the app's words. */
export type SessionChatCopyOutcome =
  | { type: "copied" }
  | { type: "empty" }
  | { type: "failed"; message?: string }

/** Puts the whole chat on the clipboard. An empty chat writes nothing over what was copied before. */
export async function copySessionChat(input: {
  api: Pick<ServerApi, "session" | "message"> | undefined
  sessionID: string
  labels: SessionChatLabels
  write: (text: string) => Promise<void>
  notify: (outcome: SessionChatCopyOutcome) => void
}) {
  const api = input.api

  if (!api) return input.notify({ type: "failed" })

  try {
    const text = await fetchSessionChatMarkdown({ sessionID: input.sessionID, api, labels: input.labels })

    if (!text) return input.notify({ type: "empty" })

    await input.write(text)
    input.notify({ type: "copied" })
  } catch (error) {
    input.notify({ type: "failed", message: error instanceof Error ? error.message : undefined })
  }
}
