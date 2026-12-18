export * as Harness from "./harness.js"

import path from "node:path"

/**
 * A foreign session still being written counts as live for this long after its
 * last write. Matches "an agent working right now", not "ran today".
 */
export const LIVE_WINDOW_MS = 5 * 60_000

export type Name = "claude" | "codex"

/** One transcript file on disk, as found by a scan. */
export interface FileInfo {
  readonly file: string
  readonly mtimeMs: number
  readonly sizeBytes: number
}

export interface UserMessage {
  readonly role: "user"
  readonly text: string
  readonly at: number
}

export interface TextPart {
  readonly type: "text"
  readonly text: string
}

export interface ReasoningPart {
  readonly type: "reasoning"
  readonly text: string
}

export interface ToolPart {
  readonly type: "tool"
  readonly id: string
  readonly name: string
  readonly input: Record<string, unknown>
  /** Undefined when the transcript never recorded the result. */
  output?: string
  isError?: boolean
  readonly at: number
  completedAt?: number
}

export type Part = TextPart | ReasoningPart | ToolPart

export interface AssistantMessage {
  readonly role: "assistant"
  readonly at: number
  /** Tool results can land after the entry itself; completedAt tracks the latest settlement. */
  completedAt: number
  readonly model?: string
  readonly parts: Part[]
}

export type Message = UserMessage | AssistantMessage

export interface Tokens {
  readonly input: number
  readonly output: number
  readonly reasoning: number
  readonly cache: { readonly read: number; readonly write: number }
}

export const zeroTokens = (): Tokens => ({ input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } })

/** One harness transcript (Claude Code or Codex) read into a harness-neutral shape. */
export interface Transcript {
  readonly harness: Name
  /** The harness's own session id (Claude `sessionId`, Codex `session_meta.id`). */
  readonly externalID: string
  /** The project directory the session ran in, when the transcript says. */
  readonly project?: string
  readonly title?: string
  readonly createdAt?: number
  readonly lastActiveAt?: number
  readonly messages: Message[]
  readonly tokens: Tokens
}

/** A found session as shown in the first-run offer: harness, project, when last active, message count, live. */
export interface Summary {
  readonly harness: Name
  /** Stable dedupe id, `${harness}:${externalID}`. */
  readonly id: string
  readonly externalID: string
  readonly file: string
  readonly project: string
  readonly title?: string
  readonly createdAt?: number
  /** Last write to the transcript file. */
  readonly updatedAt: number
  readonly messageCount: number
  readonly live: boolean
  readonly sizeBytes: number
}

export const isLive = (mtimeMs: number, nowMs: number) => nowMs - mtimeMs <= LIVE_WINDOW_MS

export function summarize(transcript: Transcript, info: FileInfo, nowMs: number): Summary {
  return {
    harness: transcript.harness,
    id: `${transcript.harness}:${transcript.externalID}`,
    externalID: transcript.externalID,
    file: info.file,
    // Without a recorded cwd the folder name (Claude's directory slug) is the best label available.
    project: transcript.project ?? path.basename(path.dirname(info.file)),
    ...(transcript.title === undefined ? {} : { title: transcript.title }),
    ...(transcript.createdAt === undefined ? {} : { createdAt: transcript.createdAt }),
    updatedAt: info.mtimeMs,
    messageCount: transcript.messages.length,
    live: isLive(info.mtimeMs, nowMs),
    sizeBytes: info.sizeBytes,
  }
}

/** Where each harness keeps its sessions, for one user home. Env overrides match the harnesses' own. */
export function roots(home: string, env: NodeJS.ProcessEnv = process.env): { claude: string; codex: string } {
  return {
    claude: path.join(env.CLAUDE_CONFIG_DIR ?? path.join(home, ".claude"), "projects"),
    codex: path.join(env.CODEX_HOME ?? path.join(home, ".codex"), "sessions"),
  }
}

/** First line of a text, capped, for a session title. */
export function titleFrom(text: string, max = 80): string | undefined {
  const line = text.split("\n").find((entry) => entry.trim().length > 0)?.trim()
  if (!line) return undefined
  return line.length <= max ? line : line.slice(0, max - 1).trimEnd() + "…"
}

/** Parses an ISO-8601 timestamp, tolerating junk. */
export function timestamp(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined
  const parsed = Date.parse(value)
  return Number.isNaN(parsed) ? undefined : parsed
}

/** Yields each parsed NDJSON line that is a plain object; blank and malformed lines are skipped. */
export function* lines(text: string): Generator<Record<string, unknown>> {
  for (const raw of text.split("\n")) {
    const line = raw.trim()
    if (!line) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(line)
    } catch {
      continue
    }
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) yield parsed as Record<string, unknown>
  }
}
