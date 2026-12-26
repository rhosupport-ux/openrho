export * as CodexHarness from "./codex.js"

import { Harness } from "./harness.js"

/**
 * Parses one Codex rollout (`~/.codex/sessions/<yyyy>/<mm>/<dd>/rollout-*.jsonl`)
 * into a harness-neutral shape. Read-only: takes the file's text, never touches disk.
 *
 * Codex's line shapes (observed across 0.4x-0.5x):
 * - `{"timestamp","type":"session_meta","payload":{"id","cwd","timestamp","model",...}}`
 * - `{"timestamp","type":"turn_context","payload":{"cwd","model",...}}`
 * - `response_item` wraps message, reasoning, function-call and function-output payloads.
 * - `event_msg` wraps event messages and may overlap response-item message records.
 * Rollouts carry no stable token-usage shape, so tokens stay zero.
 */
export function parse(text: string, options?: { title?: string }): Harness.Transcript | undefined {
  let externalID: string | undefined
  let project: string | undefined
  let model: string | undefined
  let createdAt: number | undefined
  let lastActiveAt: number | undefined
  let firstUserText: string | undefined
  const messages: Harness.Message[] = []
  const seen = new Map<string, { response_item: number; event_msg: number }>()
  const pending = new Map<string, { part: Harness.ToolPart; message: Harness.AssistantMessage }>()
  let turn = 0
  let hasTaskBoundaries = false
  let activeTurnID: string | undefined

  // Codex writes response items and event messages for the same content, with independent timestamps.
  // Pair their nth occurrence within an actual task turn. Context checkpoints are only a fallback
  // boundary for older rollouts without task_started/task_complete events.
  const duplicate = (role: string, text: string, responseItem: boolean) => {
    const key = `${turn}:${role}:${text}`
    const counts = seen.get(key) ?? { response_item: 0, event_msg: 0 }
    const form = responseItem ? "response_item" : "event_msg"
    const other = responseItem ? "event_msg" : "response_item"
    const occurrence = counts[form]++
    seen.set(key, counts)
    return occurrence < counts[other]
  }

  for (const line of Harness.lines(text)) {
    const at = Harness.timestamp(line.timestamp)
    let kind = typeof line.type === "string" ? line.type : undefined
    let payload = record(line.payload) ?? line
    if ((kind === "event_msg" || kind === "response_item") && typeof payload.type === "string") kind = payload.type
    if (
      (kind === "user_message" || kind === "agent_message" || kind === "agent_reasoning") &&
      payload.message !== undefined
    ) {
      payload = { ...payload, text: payload.message }
    }
    if (kind === "message" && payload.message !== undefined) payload = { ...payload, ...record(payload.message) }

    if (kind === "session_meta") {
      if (typeof payload.id === "string") externalID = payload.id
      if (typeof payload.cwd === "string" && payload.cwd) project = payload.cwd
      if (typeof payload.model === "string" && payload.model) model = payload.model
      const metaAt = at ?? Harness.timestamp(payload.timestamp)
      if (metaAt !== undefined) {
        if (createdAt === undefined) createdAt = metaAt
        lastActiveAt = lastActiveAt === undefined ? metaAt : Math.max(lastActiveAt, metaAt)
      }
      continue
    }
    if (kind === "task_started") {
      hasTaskBoundaries = true
      const turnID = typeof payload.turn_id === "string" ? payload.turn_id : undefined
      if (turnID === undefined || activeTurnID !== turnID) turn++
      activeTurnID = turnID
      continue
    }
    if (kind === "task_complete") {
      hasTaskBoundaries = true
      turn++
      activeTurnID = undefined
      continue
    }
    if (kind === "turn_context") {
      if (!hasTaskBoundaries) turn++
      if (typeof payload.model === "string" && payload.model) model = payload.model
      if (typeof payload.cwd === "string" && payload.cwd && project === undefined) project = payload.cwd
      continue
    }
    const responseUser = line.type === "response_item" && kind === "message" && payload.role === "user"
    let responseUserText: string | undefined
    if (responseUser) {
      responseUserText = conversationalResponseText(payload)
      if (responseUserText === undefined) continue
    }
    if (kind === "message" && payload.role === "user" && !responseUser) continue
    if (
      at !== undefined &&
      (kind === "user_message" ||
        kind === "agent_message" ||
        kind === "agent_reasoning" ||
        kind === "message" ||
        kind === "reasoning" ||
        kind === "function_call" ||
        kind === "custom_tool_call" ||
        kind === "function_call_output" ||
        kind === "custom_tool_call_output")
    ) {
      if (createdAt === undefined) createdAt = at
      lastActiveAt = lastActiveAt === undefined ? at : Math.max(lastActiveAt, at)
    }

    if (kind === "user_message" || responseUser) {
      const rawText = responseUserText ?? textOf(payload, "input_text")
      const text = rawText === undefined ? undefined : conversationalUserText(rawText)
      if (text && at !== undefined && !duplicate("user", text, line.type === "response_item")) {
        messages.push({ role: "user", text, at })
        if (firstUserText === undefined) firstUserText = text
      }
      continue
    }
    if (
      kind === "agent_reasoning" ||
      kind === "reasoning" ||
      (kind === "message" &&
        payload.role === "assistant" &&
        Array.isArray(payload.content) &&
        payload.content.some((block) => record(block)?.type === "reasoning_text"))
    ) {
      const text = textOf(payload, "reasoning_text")
      if (text && at !== undefined && !duplicate("reasoning", text, line.type === "response_item")) {
        messages.push(assistant(at, model, [{ type: "reasoning", text }]))
      }
      continue
    }
    if (kind === "agent_message" || (kind === "message" && payload.role === "assistant")) {
      const text = textOf(payload, "output_text")
      if (text && at !== undefined && !duplicate("assistant", text, line.type === "response_item")) {
        messages.push(assistant(at, model, [{ type: "text", text }]))
      }
      continue
    }
    if (kind === "function_call" || kind === "custom_tool_call") {
      const name = typeof payload.name === "string" ? payload.name : undefined
      if (!name || at === undefined) continue
      const callID =
        typeof payload.call_id === "string"
          ? payload.call_id
          : typeof payload.id === "string"
            ? payload.id
            : `call_${messages.length}`
      const tool: Harness.ToolPart = {
        type: "tool",
        id: callID,
        name,
        input: argsOf(kind === "function_call" ? payload.arguments : payload.input),
        at,
      }
      const message = assistant(at, model, [tool])
      messages.push(message)
      pending.set(callID, { part: tool, message })
      continue
    }
    if (kind === "function_call_output" || kind === "custom_tool_call_output") {
      const callID = typeof payload.call_id === "string" ? payload.call_id : undefined
      const open = callID === undefined ? undefined : pending.get(callID)
      if (!open) continue
      open.part.output = outputOf(payload.output)
      open.part.isError = false
      if (at !== undefined) {
        open.part.completedAt = at
        open.message.completedAt = Math.max(open.message.completedAt, at)
      }
      pending.delete(callID!)
    }
  }

  if (externalID === undefined) return undefined
  const finalTitle = options?.title ?? (firstUserText === undefined ? undefined : Harness.titleFrom(firstUserText))
  return {
    harness: "codex",
    externalID,
    ...(project === undefined ? {} : { project }),
    ...(finalTitle === undefined ? {} : { title: finalTitle }),
    ...(createdAt === undefined ? {} : { createdAt }),
    ...(lastActiveAt === undefined ? {} : { lastActiveAt }),
    messages,
    tokens: Harness.zeroTokens(),
  }
}

const assistant = (at: number, model: string | undefined, parts: Harness.Part[]): Harness.AssistantMessage => ({
  role: "assistant",
  at,
  completedAt: at,
  ...(model === undefined ? {} : { model }),
  parts,
})

const record = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined

/** Response-item user messages are human input unless their payload is a known Codex-injected wrapper. */
function conversationalResponseText(payload: Record<string, unknown>): string | undefined {
  const content = Array.isArray(payload.content) ? payload.content : []
  const blocks = content
    .map((block) => record(block))
    .filter((block): block is Record<string, unknown> => block !== undefined)
    .filter(
      (block) =>
        (block.type === "input_text" || block.type === "text") &&
        typeof block.text === "string" &&
        block.text.trim().length > 0,
    )
  const texts =
    blocks.length > 0
      ? blocks.map((block) => block.text as string)
      : typeof payload.text === "string" && payload.text.trim()
        ? [payload.text]
        : []
  if (texts.length === 0) return undefined
  const conversational = texts.filter((text) => !injectedContext(text))
  return conversational.length > 0 ? conversational.join("\n\n") : undefined
}

/** Exclude only Codex's known injected payloads; arbitrary markup can be genuine human input. */
function injectedContext(text: string): boolean {
  const trimmed = text.trim()
  const element = /^<([A-Za-z][A-Za-z0-9_.:-]*)(?:\s[^>]*)?>[\s\S]*<\/([A-Za-z][A-Za-z0-9_.:-]*)>$/.exec(trimmed)
  if (
    element &&
    element[1] === element[2] &&
    (element[1] === "environment_context" || element[1] === "user_instructions" || element[1] === "turn_aborted")
  )
    return true
  // Codex writes AGENTS.md guidance as one exact structure (codex-rs core/src/context/user_instructions.rs):
  // a "# AGENTS.md instructions[ for <dir>]" heading, one blank line, then an <INSTRUCTIONS> block whose
  // closing tag ends the payload. Anything that only resembles it — a bare heading, a partial paste, a
  // quote, trailing prose — is a human message.
  return /^# AGENTS\.md instructions(?: for [^\r\n]+)?\r?\n\r?\n<INSTRUCTIONS>\r?\n[\s\S]*\r?\n<\/INSTRUCTIONS>$/.test(
    trimmed,
  )
}

/** Codex persists IDE context and the actual request together; only the latter is display conversation. */
function conversationalUserText(text: string): string {
  const trimmed = text.trim()
  const ideHeading = "# Context from my IDE setup:"
  const requestHeading = "## My request for Codex:"
  if (!trimmed.startsWith(ideHeading)) return text
  const request = trimmed.indexOf(requestHeading)
  return request === -1 ? text : trimmed.slice(request + requestHeading.length).trim()
}

/** The title-sized words the person typed on this line, without what Codex itself puts there. */
export function typedText(line: Record<string, unknown>) {
  const payload = record(line.payload) ?? line
  const value =
    payload.type === "user_message"
      ? payload.message
      : payload.type === "message" && payload.role === "user"
        ? textOf(payload, "input_text")
        : undefined
  if (typeof value !== "string" || injectedContext(value)) return
  return Harness.titleFrom(conversationalUserText(value))
}

/** Message text: a plain `text` field, or readable parts of content/reasoning summary arrays. */
function textOf(payload: Record<string, unknown>, partType: string): string | undefined {
  if (typeof payload.text === "string" && payload.text.trim()) return payload.text
  const content = Array.isArray(payload.content) ? payload.content : []
  const summary = partType === "reasoning_text" && Array.isArray(payload.summary) ? payload.summary : []
  const texts = [...content, ...summary]
    .map((block) => record(block))
    .filter((block): block is Record<string, unknown> => block !== undefined)
    .filter(
      (block) =>
        (block.type === partType ||
          block.type === "text" ||
          (partType === "reasoning_text" && block.type === "summary_text")) &&
        typeof block.text === "string",
    )
    .map((block) => block.text as string)
    .filter((text) => text.trim().length > 0)
  return texts.length > 0 ? texts.join("\n\n") : undefined
}

/** Tool arguments: a JSON string when it parses to an object, otherwise wrapped raw. */
function argsOf(raw: unknown): Record<string, unknown> {
  if (typeof raw === "object" && raw !== null && !Array.isArray(raw)) return raw as Record<string, unknown>
  if (typeof raw === "string") {
    try {
      const parsed: unknown = JSON.parse(raw)
      if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed))
        return parsed as Record<string, unknown>
      return { value: parsed }
    } catch {
      return { value: raw }
    }
  }
  return {}
}

/** Tool output: codex writes a string, or an object carrying one. */
function outputOf(raw: unknown): string {
  if (typeof raw === "string") return raw
  const wrapped = record(raw)
  if (wrapped && typeof wrapped.output === "string") return wrapped.output
  if (wrapped && typeof wrapped.content === "string") return wrapped.content
  return JSON.stringify(raw ?? null) ?? ""
}
