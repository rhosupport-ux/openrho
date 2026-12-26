export * as ClaudeHarness from "./claude.js"

import { Harness } from "./harness.js"

/**
 * Parses one Claude Code transcript (`~/.claude/projects/<dir-slug>/<session>.jsonl`)
 * into a harness-neutral shape. Read-only: takes the file's text, never touches disk.
 *
 * Claude Code's line shapes (observed across 2.x):
 * - `{"type":"summary","summary":"...","leafUuid":"..."}` — the session's title
 * - `{"type":"user","uuid","parentUuid","sessionId","cwd","timestamp","isSidechain","message":{"role":"user","content": string | blocks}}`
 * - `{"type":"assistant","uuid",...,"message":{"role":"assistant","model","content": blocks},"usage":{...}}`
 * User entries whose content is only `tool_result` blocks are tool plumbing, not
 * human turns; the results fold into the matching `tool_use` part instead.
 * `isSidechain: true` entries are subagent transcripts and are skipped.
 */
export function parse(text: string): Harness.Transcript | undefined {
  let sessionID: string | undefined
  let project: string | undefined
  let title: string | undefined
  /** The tool's own title for the chat, and the newest words of the person. */
  let named: string | undefined
  let words: string | undefined
  let createdAt: number | undefined
  let lastActiveAt: number | undefined
  let inputTokens = 0
  let outputTokens = 0
  let cacheRead = 0
  let cacheWrite = 0
  const messages: Harness.Message[] = []
  /** Claude's own summaries of earlier chats: kept as messages, never a title. */
  const summaries = new Set<Harness.Message>()
  const usageIDs = new Set<string>()
  /** tool_use id -> its part and message, waiting for the tool_result entry. */
  const pending = new Map<string, { part: Harness.ToolPart; message: Harness.AssistantMessage }>()

  for (const line of Harness.lines(text)) {
    // Summary lines carry no sessionId; a file holds one session, so its summary titles it.
    if (line.type === "summary") {
      if (typeof line.summary === "string" && line.summary.trim()) title = line.summary.trim()
      continue
    }
    if (line.type === "ai-title" && typeof line.aiTitle === "string") named = Harness.titleFrom(line.aiTitle) ?? named
    // A branched chat is named by the tool after the words it was branched at, which says nothing about now.
    if (line.type === "custom-title" && typeof line.customTitle === "string" && !line.customTitle.endsWith("(Branch)"))
      named ??= Harness.titleFrom(line.customTitle)
    if (line.type === "last-prompt") {
      words = Harness.typed(line.lastPrompt) ?? words
      continue
    }
    if (typeof line.sessionId !== "string" || line.isSidechain === true) continue
    if (sessionID === undefined) sessionID = line.sessionId
    // One file, one session: ignore foreign entries rather than mixing transcripts.
    if (line.sessionId !== sessionID) continue
    const at = Harness.timestamp(line.timestamp)
    if (at !== undefined) {
      if (createdAt === undefined) createdAt = at
      lastActiveAt = lastActiveAt === undefined ? at : Math.max(lastActiveAt, at)
    }

    if (typeof line.cwd === "string" && project === undefined) project = line.cwd

    const message = record(line.message)
    if (line.type === "user") {
      const content = message?.content
      if (typeof content === "string") {
        const own = Harness.spoken(content)
        if (own === undefined || at === undefined) continue
        messages.push({ role: "user", text: own, at })
        if (line.isCompactSummary === true) summaries.add(messages.at(-1)!)
        continue
      }
      if (!Array.isArray(content)) continue
      const texts: string[] = []
      for (const block of content) {
        if (typeof block !== "object" || block === null) continue
        const part = block as Record<string, unknown>
        if (part.type === "text" && typeof part.text === "string") {
          const own = Harness.spoken(part.text)
          if (own !== undefined) texts.push(own)
        } else if (part.type === "tool_result" && typeof part.tool_use_id === "string") {
          const open = pending.get(part.tool_use_id)
          if (!open) continue
          open.part.output = textify(part.content)
          open.part.isError = part.is_error === true
          if (at !== undefined) {
            open.part.completedAt = at
            open.message.completedAt = Math.max(open.message.completedAt, at)
          }
          pending.delete(part.tool_use_id)
        }
      }
      if (texts.length > 0 && at !== undefined) messages.push({ role: "user", text: texts.join("\n\n"), at })
      if (line.isCompactSummary === true && texts.length > 0 && messages.length) summaries.add(messages.at(-1)!)
      continue
    }

    if (line.type === "assistant") {
      const usage = record(message?.usage) ?? record(line.usage)
      const usageID =
        typeof line.requestId === "string"
          ? line.requestId
          : typeof message?.id === "string"
            ? message.id
            : typeof line.uuid === "string"
              ? line.uuid
              : undefined
      if (usage && (usageID === undefined || !usageIDs.has(usageID))) {
        inputTokens += number(usage.input_tokens)
        outputTokens += number(usage.output_tokens)
        cacheRead += number(usage.cache_read_input_tokens)
        cacheWrite += number(usage.cache_creation_input_tokens)
        if (usageID !== undefined) usageIDs.add(usageID)
      }
      const content = message?.content
      if (!Array.isArray(content) || at === undefined) continue
      const model = typeof message?.model === "string" ? message.model : undefined
      const assistant: Harness.AssistantMessage = { role: "assistant", at, completedAt: at, parts: [], ...(model ? { model } : {}) }
      for (const block of content) {
        if (typeof block !== "object" || block === null) continue
        const part = block as Record<string, unknown>
        if (part.type === "text" && typeof part.text === "string" && part.text.trim()) {
          assistant.parts.push({ type: "text", text: part.text })
        } else if (part.type === "thinking" && typeof part.thinking === "string" && part.thinking.trim()) {
          assistant.parts.push({ type: "reasoning", text: part.thinking })
        } else if (part.type === "tool_use" && typeof part.id === "string" && typeof part.name === "string") {
          const tool: Harness.ToolPart = {
            type: "tool",
            id: part.id,
            name: part.name,
            input:
              typeof part.input === "object" && part.input !== null && !Array.isArray(part.input)
                ? (part.input as Record<string, unknown>)
                : {},
            at,
          }
          assistant.parts.push(tool)
          pending.set(tool.id, { part: tool, message: assistant })
        }
      }
      if (assistant.parts.length > 0) messages.push(assistant)
    }
  }

  if (sessionID === undefined || messages.length === 0) return undefined
  const first = messages
    .filter((message) => message.role === "user" && !summaries.has(message))
    .map((message) => (message.role === "user" ? Harness.typed(message.text) : undefined))
    .find((found) => found !== undefined)
  const finalTitle = named ?? title ?? words ?? first
  return {
    harness: "claude",
    externalID: sessionID,
    ...(project === undefined ? {} : { project }),
    ...(finalTitle === undefined ? {} : { title: finalTitle }),
    ...(createdAt === undefined ? {} : { createdAt }),
    ...(lastActiveAt === undefined ? {} : { lastActiveAt }),
    messages,
    tokens: {
      input: inputTokens,
      output: outputTokens,
      reasoning: 0,
      cache: { read: cacheRead, write: cacheWrite },
    },
  }
}

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined

const number = (value: unknown): number => (typeof value === "number" && Number.isFinite(value) ? value : 0)

/** A tool_result body: plain string, text blocks, or something we stringify for the record. */
function textify(content: unknown): string {
  if (typeof content === "string") return content
  if (Array.isArray(content)) {
    const texts = content
      .map((block) => record(block))
      .filter((block): block is Record<string, unknown> => block !== undefined)
      .filter((block) => block.type === "text" && typeof block.text === "string")
      .map((block) => block.text as string)
    if (texts.length > 0) return texts.join("\n")
  }
  return JSON.stringify(content ?? null) ?? ""
}
