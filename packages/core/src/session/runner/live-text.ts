export * as LiveText from "./live-text.js"

import type { SessionMessage } from "../message.js"

type Kind = "text" | "reasoning"

/**
 * What the model wrote so far in the open text or reasoning part of locally running assistant messages. Deltas are only
 * published as ephemeral events, so message reads overlay it onto the running part; this keeps clients that load a
 * session mid-stream, or come back to it after a lost connection, from seeing an empty part.
 */
const live = { text: new Map<string, string>(), reasoning: new Map<string, string>() }

export function start(kind: Kind, messageID: string) {
  live[kind].set(messageID, "")
}

export function append(kind: Kind, messageID: string, delta: string) {
  const text = live[kind].get(messageID)
  if (text === undefined) return
  live[kind].set(messageID, text + delta)
}

export function end(kind: Kind, messageID: string) {
  live[kind].delete(messageID)
}

export function overlay(message: SessionMessage.Info): SessionMessage.Info
export function overlay(message: SessionMessage.MediaInfo): SessionMessage.MediaInfo
export function overlay(message: SessionMessage.Info | SessionMessage.MediaInfo) {
  if (message.type !== "assistant") return message
  const text = live.text.get(message.id)
  const reasoning = live.reasoning.get(message.id)
  if (text === undefined && reasoning === undefined) return message
  const last = {
    text: message.content.findLastIndex((part) => part.type === "text"),
    reasoning: message.content.findLastIndex((part) => part.type === "reasoning"),
  }
  return {
    ...message,
    content: message.content.map((part, position) => {
      if (part.type === "text" && text !== undefined && position === last.text) return { ...part, text }
      if (part.type === "reasoning" && reasoning !== undefined && position === last.reasoning)
        return { ...part, text: reasoning }
      return part
    }),
  }
}
