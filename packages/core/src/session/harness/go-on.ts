export * as GoOn from "./go-on.js"

import fs from "node:fs/promises"
import path from "node:path"
import type { SessionMessage } from "@openrho/schema/session-message"
import type { EnvSecretRedact } from "../../env-secret/redact.js"

/** What a hand-over is made from: the chat itself, its Git, and what the computer knows to hide. */
export interface Chat {
  readonly id: string
  readonly title?: string
  readonly directory: string
}

export interface Input {
  readonly chat: Chat
  readonly messages: readonly SessionMessage.Info[]
  readonly branch?: string
  readonly commit?: string
  readonly now: number
  /** Hides the values of secrets the app knows, so none of them lands in a file another program reads. */
  readonly redactor?: EnvSecretRedact.Redactor
}

/** The first thing asked is a goal, not a transcript: a very long one is shortened, never dropped. */
const GOAL_CHARS = 4_000
/** The newest work, not the whole run. */
const WORK_LINES = 60
const WORK_CHARS = 300

/** The tools that change files and run commands, in rho's names and in the names other harnesses use. */
const CHANGED = new Set(["write", "edit", "write_file", "apply_patch"])
const RAN = new Set(["shell", "bash"])

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value : undefined)

const oneLine = (value: string) => {
  const line = value.trim().replaceAll(/\s+/g, " ")
  return line.length > WORK_CHARS ? line.slice(0, WORK_CHARS) + "…" : line
}

const shorten = (value: string, limit: number) =>
  value.length > limit
    ? value.slice(0, limit).trimEnd() + "\n\n(The goal is shortened here; the chat has the rest.)"
    : value

/** What a person would call the message: their own words, or the assistant's. Tool-only steps say nothing. */
function said(message: SessionMessage.Info): string | undefined {
  if (message.type === "user") return message.text.trim() || undefined
  if (message.type !== "assistant") return undefined
  const words = message.content.flatMap((item) => (item.type === "text" && item.text.trim() ? [item.text.trim()] : []))
  return words.length ? words.join("\n\n") : undefined
}

/** The chat's own todo list: the input of the latest completed todowrite call. */
function steps(messages: readonly SessionMessage.Info[]) {
  const call = messages
    .flatMap((message) => (message.type === "assistant" ? message.content : []))
    .findLast((item) => item.type === "tool" && item.name === "todowrite" && item.state.status === "completed")
  const todos = call?.type === "tool" && call.state.status === "completed" ? call.state.input.todos : undefined
  if (!Array.isArray(todos)) return []

  return todos.flatMap((item) => {
    if (typeof item !== "object" || item === null || !("content" in item) || typeof item.content !== "string") return []
    const done = "status" in item && item.status === "completed"
    return ["- [" + (done ? "x" : " ") + "] " + oneLine(item.content)]
  })
}

/** A command is a string in rho, and a list of words in some other harnesses. */
function commandOf(value: unknown) {
  if (typeof value === "string") return value
  if (!Array.isArray(value)) return undefined
  const words = value.filter((word): word is string => typeof word === "string")
  return words.length ? words.join(" ") : undefined
}

/** What was done, from the tools themselves: files written and commands run. No model writes this. */
function done(messages: readonly SessionMessage.Info[]) {
  const lines: string[] = []
  const seen = new Set<string>()
  for (const message of messages) {
    if (message.type !== "assistant") continue
    for (const item of message.content) {
      if (item.type !== "tool" || item.state.status !== "completed") continue
      const input = item.state.input
      const name = item.name.toLowerCase()
      const changed = CHANGED.has(name) ? (text(input.path) ?? text(input.file_path)) : undefined
      const ran = RAN.has(name) ? commandOf(input.command) : undefined
      const line = changed ? "Edited " + oneLine(changed) : ran ? "Ran " + oneLine(ran) : undefined
      if (!line || seen.has(line)) continue
      seen.add(line)
      lines.push("- " + line)
    }
  }
  return lines.slice(-WORK_LINES)
}

/** The file a person's other program reads: the goal, what was done, what is left, where it is, and the newest words. */
export function markdown(input: Input): string {
  const { chat, messages } = input
  const goal = messages.find((message) => message.type === "user" && message.text.trim())
  const work = done(messages)
  const todos = steps(messages)
  const words = messages.flatMap((message) => {
    const value = said(message)

    return value ? [{ role: message.type === "user" ? "You" : "Assistant", value }] : []
  })
  const last = words.slice(-2)
  const lines = [
    "# Go on in another program",
    "",
    "Chat: " + (chat.title?.trim() || "New chat"),
    "Folder: " + chat.directory,
    "Branch: " + (input.branch?.trim() || "Not known"),
    "Last commit: " + (input.commit?.trim() || "Not known"),
    "Written: " + new Date(input.now).toISOString(),
    "",
    "## The goal",
    "",
    goal?.type === "user" ? shorten(goal.text.trim(), GOAL_CHARS) : "Nothing was asked in this chat.",
    "",
    "## What was done",
    "",
    ...(work.length ? work : ["The chat recorded no file changes or commands."]),
    "",
    "## Open steps",
    "",
    ...(todos.length ? todos : ["The chat kept no list of steps."]),
    "",
    ...(last.length
      ? ["## The last two messages", "", ...last.flatMap((entry) => ["### " + entry.role, "", entry.value, ""])]
      : []),
  ]

  const out = lines.join("\n")
  return input.redactor ? input.redactor.text(out) : out
}

/** `ses_abc` at 2026-12-24T15:30:00Z is `ses_abc-20261224-153000.md`. */
export function fileName(chatID: string, now: number) {
  const iso = new Date(now).toISOString().slice(0, 19)
  return chatID + "-" + iso.slice(0, 10).replaceAll("-", "") + "-" + iso.slice(11).replaceAll(":", "") + ".md"
}

/** Takes away every hand-over of a chat, when the chat itself is deleted. */
export async function forget(directory: string, chatID: string) {
  const names = await fs.readdir(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return []
    throw error
  })
  await Promise.all(
    names
      .filter((name) => name.startsWith(chatID + "-"))
      .map((name) => fs.rm(path.join(directory, name), { force: true })),
  )
}

/** Writes the hand-over with only its owner allowed to read it, and returns where it is. */
export async function write(directory: string, input: Input) {
  await fs.mkdir(directory, { recursive: true })
  const file = path.join(directory, fileName(input.chat.id, input.now))
  const tmp = file + "." + process.pid + ".tmp"
  await fs.writeFile(tmp, markdown(input), { mode: 0o600 })
  await fs.rename(tmp, file)
  return file
}
