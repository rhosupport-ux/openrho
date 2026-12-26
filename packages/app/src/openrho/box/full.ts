import type { SessionMessageInfo } from "@openrho/client/promise"

export type Shares = { said: number; files: number; skills: number; pictures: number }

// What a tool brought in that is not a file: skills, connectors and the web.
const BY_NAME = /skill|mcp|web|search|browser|memory/i

const PICTURE = 1_000

const size = (text: string | undefined) => (text ? text.length / 4 : 0)

/**
 * What fills a chat. The engine counts only the whole, so the parts are measured by their text and set to that whole;
 * what nobody said or read (our own instructions, the skills and the connectors) is the rest.
 */
export function shares(messages: readonly SessionMessageInfo[], total: number): Shares {
  let said = 0
  let files = 0
  let skills = 0
  let pictures = 0
  const start = messages.findLastIndex((message) => message.type === "compaction" && message.status === "completed")

  for (const message of messages.slice(start + 1)) {
    if (message.type === "user") {
      said += size(message.text)
      pictures += (message.files ?? []).filter((file) => file.mime.startsWith("image/")).length * PICTURE
    }

    if (message.type !== "assistant") continue

    for (const part of message.content) {
      if (part.type === "text" || part.type === "reasoning") said += size(part.text)

      if (part.type !== "tool") continue
      const state = part.state
      const input = state.status === "streaming" ? state.input : JSON.stringify(state.input)
      const output = state.status === "completed" ? state.content : []
      const text = size(input) + output.reduce((sum, item) => sum + (item.type === "text" ? size(item.text) : 0), 0)

      if (BY_NAME.test(part.name)) skills += text
      else files += text
      pictures += output.filter((item) => item.type === "file" && item.mime.startsWith("image/")).length * PICTURE
    }
  }

  const known = said + files + skills + pictures

  // Measured more than there is: the measure is rough, the whole is not.
  if (known >= total) {
    const scale = known ? total / known : 0

    return { said: said * scale, files: files * scale, skills: skills * scale, pictures: pictures * scale }
  }

  return { said, files, skills: skills + total - known, pictures }
}
