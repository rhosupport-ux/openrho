import type { JsonValue, SessionMessageInfo } from "@openrho/client/promise"
import { sessionTodos } from "@/session/composer/todos"
import { parseVoiceDelegation } from "@/session/timeline/voice-delegation"

/** What the main chat did, as the side chat is told it with every question. */
export type BesideNotes = {
  /** Turns that ended since the side chat was made: what was asked and what was answered. */
  readonly before?: readonly { readonly asked: string; readonly answered: string }[]
  readonly asked?: string
  /** What it wrote last. */
  readonly said?: string
  readonly changed?: readonly string[]
  readonly ran?: readonly string[]
  readonly todo?: readonly string[]
  /** What it is doing now. */
  readonly now?: string
}

type Call = { readonly tool: string; readonly input: Readonly<Record<string, JsonValue>>; readonly running: boolean }

const CHANGES = new Set(["write", "edit", "patch", "apply_patch", "multiedit"])

const LIST = 12

/** Read from the chat itself, so nothing has to be noted down while nobody asks. `since`: the last message a side chat already has. */
export function besideNotes(messages: readonly SessionMessageInfo[], since?: string): BesideNotes {
  const from = since ? messages.findIndex((message) => message.id === since) + 1 : 0
  const turns = Array.from(split(messages))
  const current = turns.at(-1)
  const calls = (current?.rest ?? []).flatMap(callsOf)
  const running = calls.findLast((call) => call.running)

  const before = turns.slice(0, -1).flatMap((turn) =>
    since !== undefined && turn.at >= from ? [{ asked: brief(turn.asked, 300), answered: brief(lastWords(turn.rest), 600) }] : [],
  )

  const notes = {
    before: before.slice(-4),
    asked: brief(current?.asked ?? "", 600),
    said: brief(lastWords(current?.rest ?? []), 900),
    changed: unique(calls.filter((call) => CHANGES.has(call.tool) && !call.running).flatMap(filesOf)).slice(-LIST),
    ran: calls.flatMap((call) => (call.tool === "shell" && !call.running ? [nameOf(call)] : [])).slice(-LIST),
    todo: sessionTodos(messages).map((todo) => `${todo.status}: ${brief(todo.content, 160)}`),
    now: running ? nameOf(running) : "",
  }

  return Object.fromEntries(Object.entries(notes).filter(([, value]) => value.length > 0))
}

function* split(messages: readonly SessionMessageInfo[]) {
  let turn: { at: number; asked: string; rest: SessionMessageInfo[] } | undefined

  for (const [at, message] of messages.entries()) {
    if (message.type !== "user") {
      turn?.rest.push(message)
      continue
    }

    if (turn) yield turn
    turn = { at, asked: parseVoiceDelegation(message.text)?.instruction ?? message.text, rest: [] }
  }

  if (turn) yield turn
}

function lastWords(messages: readonly SessionMessageInfo[]) {
  return (
    messages
      .flatMap((message) => (message.type === "assistant" ? message.content : []))
      .findLast((part) => part.type === "text" && !!part.text.trim()) as { text: string } | undefined
  )?.text ?? ""
}

/** The calls of one message, and those a program of it made. */
function callsOf(message: SessionMessageInfo): Call[] {
  if (message.type !== "assistant") return []

  return message.content.flatMap((part) => {
    if (part.type !== "tool") return []
    const input = part.state.status === "streaming" ? {} : part.state.input
    const inside = part.state.status === "streaming" ? undefined : part.state.metadata?.toolCalls
    const running = part.state.status === "streaming" || part.state.status === "running"
    const nested = Array.isArray(inside) ? inside.flatMap(nestedCall) : []

    // A program that already called something is told by what it called.
    return nested.length ? nested : [{ tool: part.name, input, running }]
  })
}

function nestedCall(value: JsonValue): Call[] {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return []
  const { tool, input, status } = value

  if (typeof tool !== "string") return []

  return [
    {
      tool,
      input: typeof input === "object" && input !== null && !Array.isArray(input) ? input : {},
      running: status === "running",
    },
  ]
}

/** What a person would call this step: its own description where it has one, as the chat shows it. */
const nameOf = (call: Call) =>
  brief(textOf(call.input.description) || `${call.tool} ${filesOf(call)[0] ?? textOf(call.input.command)}`, 200)

function filesOf(call: Call) {
  const named = ["path", "filePath", "file"].map((key) => textOf(call.input[key])).find(Boolean)

  if (named) return [named]
  const patch = textOf(call.input.patchText) || textOf(call.input.patch) || textOf(call.input.input)

  return [...patch.matchAll(/^\*\*\* (?:Add|Update|Delete) File: (.+)$/gm)].map((found) => found[1]!.trim())
}

const textOf = (value: JsonValue | undefined) => (typeof value === "string" ? value : "")

const unique = (list: readonly string[]) => [...new Set(list)]

function brief(text: string, limit: number) {
  const line = text.replace(/\s+/g, " ").trim()

  return line.length <= limit ? line : `${line.slice(0, limit - 1).trimEnd()}…`
}
