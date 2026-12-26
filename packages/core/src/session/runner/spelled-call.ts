export * as SpelledCall from "./spelled-call.js"

import { StreamEvent, type LLMRequest } from "@openrho/ai/effect"
import { Identifier } from "@openrho/schema/identifier"
import { isRecord } from "@openrho/util/record"

/*
 * Small open models sometimes write a tool call into their answer instead of making it. Read here, it becomes the call
 * the model meant and takes the same way as any other: the same questions to the person, the same limits.
 *
 * Only what the model itself wants to run counts: the call stands on a line of its own, ends the answer, sits in no
 * code block, names a tool of this request, and was not copied out of a page, a file or a message. Everything else
 * stays the text it was.
 */

export interface Call {
  readonly name: string
  readonly input: Record<string, unknown>
}

type Tools = ReadonlyMap<string, Record<string, unknown>>

const MARKS = [
  "<tool_call>",
  "<|tool_call|>",
  "<function=",
  "[TOOL_CALLS]",
  "```tool_code\n",
  "```tool_call\n",
  "tool_code\n",
]

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** Values between tags carry no type. The tool says which of them are not words. */
const typed = (schema: Record<string, unknown>, key: string, value: string) => {
  const properties = isRecord(schema.properties) ? schema.properties : {}
  const property = properties[key]
  if (!isRecord(property) || property.type === undefined || property.type === "string") return value

  return parsed(value.trim()) ?? value
}

const named = (tools: Tools, name: string, input: unknown): Call[] | undefined => {
  const read = typeof input === "string" ? parsed(input) : input

  return tools.has(name) && isRecord(read) ? [{ name, input: read }] : undefined
}

/** Every call or none: half of what the model wanted is not what it wanted. */
const all = (calls: ReadonlyArray<Call[] | undefined>): Call[] | undefined =>
  calls.length > 0 && calls.every((call) => call !== undefined) ? calls.flat() : undefined

const json = (tools: Tools, text: string): Call[] | undefined => {
  const value = parsed(text)

  return all(
    (Array.isArray(value) ? value : [value]).map((item: unknown) =>
      isRecord(item) && typeof item.name === "string"
        ? named(tools, item.name, item.arguments ?? item.parameters ?? {})
        : undefined,
    ),
  )
}

/** Pairs of tags and nothing else between them. */
const pairs = (tools: Tools, name: string, body: string, pair: RegExp) => {
  if (body.replace(pair, "").trim()) return undefined
  const schema = tools.get(name) ?? {}
  const values = [...body.matchAll(pair)].map(([, key = "", value = ""]) => [key, typed(schema, key, value)] as const)

  return named(tools, name, Object.fromEntries(values))
}

const functionTag = (tools: Tools, text: string) => {
  const [, name = "", body = ""] = /^<function=([\w.-]+)>([\s\S]*?)(?:<\/function>)?$/.exec(text) ?? []

  return body.trimStart().startsWith("{")
    ? named(tools, name, body)
    : pairs(tools, name, body, /<parameter=([\w.-]+)>\n?([\s\S]*?)\n?<\/parameter>/g)
}

/** GLM's own way: the name, then keys and values in tags. */
const argTags = (tools: Tools, text: string) => {
  const [, name = "", body = ""] = /^([\w.-]+)\s*((?:<arg_key>[\s\S]*)?)$/.exec(text) ?? []

  return pairs(tools, name, body, /<arg_key>([\s\S]*?)<\/arg_key>\s*<arg_value>([\s\S]*?)<\/arg_value>/g)
}

const WORDS: Record<string, unknown> = { True: true, true: true, False: false, false: false, None: null, null: null }

/** `name(key="value")`, on its own or inside `print(...)`. */
const line = (tools: Tools, text: string): Call[] | undefined => {
  const inner = /^print\(([\s\S]*)\)$/.exec(text)?.[1] ?? text
  const [, name = "", body = ""] = /^(?:default_api\.)?([\w-]+)\(([\s\S]*)\)$/.exec(inner.trim()) ?? []
  const input: Record<string, unknown> = {}
  const value = /\s*(\w+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|(-?\d+(?:\.\d+)?|\w+))\s*(?:,|$)/y
  const rest = body.trimEnd()

  while (value.lastIndex < rest.length) {
    const found = value.exec(rest)
    if (!found) return undefined
    const [, key = "", double, single, bare = ""] = found
    const quoted = double ?? single?.replaceAll("\\'", "'").replace(/\\.|"/g, (sign) => (sign === '"' ? '\\"' : sign))
    const read =
      quoted === undefined
        ? bare in WORDS
          ? WORDS[bare]
          : parsed(bare)
        : parsed(`"${quoted.replaceAll("\n", "\\n").replaceAll("\t", "\\t")}"`)
    if (read === undefined) return undefined
    input[key] = read
  }

  return named(tools, name, input)
}

const FORMS: ReadonlyArray<readonly [RegExp, (tools: Tools, text: string) => Call[] | undefined]> = [
  [
    /^<tool_call>([\s\S]*?)(?:<\/tool_call>|$)/,
    (tools, text) => json(tools, text) ?? functionTag(tools, text) ?? argTags(tools, text),
  ],
  [/^<\|tool_call\|>([\s\S]*?)(?:<\|\/tool_call\|>|$)/, json],
  [/^(<function=[\s\S]*?(?:<\/function>|$))/, functionTag],
  [/^\[TOOL_CALLS\]([\s\S]*)$/, json],
  [/^```tool_call\n([\s\S]*?)(?:```|$)/, json],
  [
    /^(?:```)?tool_code\n([\s\S]*?)(?:```|$)/,
    (tools, text) => line(tools, text) ?? all(text.split("\n").map((row) => line(tools, row.trim()))),
  ],
]

/** The calls a text consists of, or undefined when anything in it is something else. */
export function read(text: string, tools: Tools): ReadonlyArray<Call> | undefined {
  const calls: Call[] = []
  let rest = text.trim()

  while (rest) {
    const form = FORMS.find(([pattern]) => pattern.test(rest))
    const [whole = "", body = ""] = form?.[0].exec(rest) ?? []
    const found = form?.[1](tools, body.trim())
    if (!found) return undefined
    calls.push(...found)
    rest = rest.slice(whole.length).trim()
  }

  return calls.length > 0 ? calls : undefined
}

const squeezed = (text: string) => text.replace(/\s+/g, "")

/** Whether these words came to the model from outside: a page, a file, a mail, or the person. */
const copied = (text: string, messages: LLMRequest["messages"]) => {
  const words = squeezed(text)

  return messages.some(
    (message) =>
      message.role !== "assistant" &&
      message.content.some((part) => {
        if (part.type === "text") return squeezed(part.text).includes(words)
        if (part.type !== "tool-result") return false
        const said =
          part.result.type === "content"
            ? part.result.value.map((item) => (item.type === "text" ? item.text : "")).join("")
            : typeof part.result.value === "string"
              ? part.result.value
              : JSON.stringify(part.result.value)

        return squeezed(said ?? "").includes(words)
      }),
  )
}

const toolsOf = (request: LLMRequest): Tools =>
  new Map(
    request.toolChoice?.type === "none"
      ? []
      : request.tools.flatMap((tool) => (tool.type === "tool" ? [[tool.name, tool.inputSchema] as const] : [])),
  )

/**
 * Reads one model answer event by event. Words pass at once; from the start of a line that may be a call on they are
 * held until it is clear what they are.
 */
export function reader(request: LLMRequest) {
  const tools = toolsOf(request)
  let held: StreamEvent[] = []
  /** The start of the line being written, enough of it to tell a mark or a code block. */
  let row = ""
  let code = false
  let marked = false
  let shown = false
  let made = false

  const release = () => {
    const events = held
    held = []
    marked = false
    shown ||= events.some((event) => event.type === "text-delta")

    return events
  }

  const words = (event: Extract<StreamEvent, { type: "text-delta" }>): StreamEvent[] => {
    if (marked) {
      held.push(event)

      return []
    }

    const out: StreamEvent[] = []
    for (const piece of event.text.split(/(?<=\n)/)) {
      row = (row + piece).slice(0, 40)
      const start = row.trimStart()
      const blank = !start
      held.push(StreamEvent.textDelta({ ...event, text: piece }))
      marked ||= !code && MARKS.some((mark) => start.startsWith(mark))

      const open = blank ? !shown || !piece.endsWith("\n") : !code && MARKS.some((mark) => mark.startsWith(start))
      if (!marked && !open) out.push(...release())
      if (!piece.endsWith("\n")) continue
      if (!marked && start.startsWith("```")) code = !code
      row = ""
    }

    return out
  }

  const settle = (): StreamEvent[] => {
    const text = held.map((event) => (event.type === "text-delta" ? event.text : "")).join("")
    const calls = marked && !made && !copied(text, request.messages) ? read(text, tools) : undefined
    if (!calls) return release()

    const end = held.find((event) => event.type === "text-end")
    // A closing text repeats the whole answer, the call with it. The words shown so far are the answer.
    const closing =
      shown && end ? [StreamEvent.textEnd({ id: end.id, ...(end.native ? { native: end.native } : {}) })] : []
    held = []
    marked = false
    made = true

    return [...closing, ...calls.map((call) => StreamEvent.toolCall({ id: `call_${Identifier.ascending()}`, ...call }))]
  }

  return {
    next: (event: StreamEvent): ReadonlyArray<StreamEvent> => {
      if (tools.size === 0) return [event]
      if (event.type === "text-delta") return words(event)
      if (event.type === "text-start") {
        const before = release()
        row = ""
        code = false
        shown = false
        // A second opening before the first one ended is the provider's fault, for the step to see at once.
        if (before.some((item) => item.type === "text-start")) return [...before, event]
        held.push(event)

        return before
      }
      if (event.type === "text-end") {
        held.push(event)

        return marked ? [] : release()
      }
      if (event.type === "step-finish" || event.type === "finish") {
        const complete = event.reason === "stop" || event.reason === "tool-calls"
        const before = complete ? settle() : release()

        return [...before, made && event.reason === "stop" ? { ...event, reason: "tool-calls" } : event]
      }
      if (event.type === "tool-call" || event.type === "tool-input-start") made = true

      return [...release(), event]
    },
    /** What is still held when an answer breaks off. Nothing the model wrote is lost; an opening without words is none. */
    rest: (): ReadonlyArray<StreamEvent> =>
      held.some((event) => event.type === "text-delta" && event.text.trim()) ? release() : [],
  }
}
