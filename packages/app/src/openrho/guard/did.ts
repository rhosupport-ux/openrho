import type { SessionMessageInfo } from "@openrho/client/promise"
import { factsOf, toolName } from "@openrho/session-ui/timeline/facts"
import { created } from "../made"

/** What a chat did that a person would call work: a command, a file, or something sent out. */
export type DidKind = "command" | "file" | "send" | "tool" | "web"

export type Did = {
  /** The call it was read from, which the line opens in the chat. */
  readonly partID: string
  readonly messageID: string
  /** When the call was made. */
  readonly at: number
  readonly kind: DidKind
  /** A file's change; only on a file. */
  readonly change?: "made" | "changed" | "deleted"
  /** The file, the command, the address, the words searched for, or the connector's tool. */
  readonly name: string
  /** How many calls a script made, when it made any. */
  readonly steps?: number
  /** A Code Mode script, which has no command line of its own. */
  readonly script?: boolean
  readonly failed: boolean
}

/** How many lines the list shows at a time: a chat with thousands of calls opens at once. */
export const DID_PAGE = 50

/** Connector tools whose own name says the thing leaves the computer. A mail tool that only lists is not one. */
const SENDS = new Set([
  "send",
  "reply",
  "post",
  "publish",
  "submit",
  "comment",
  "share",
  "invite",
  "upload",
  "forward",
  "announce",
  "broadcast",
  "tweet",
])

/** Tools that neither change anything nor send anything: reading, searching, thinking, asking, handing on. */
const QUIET = new Set([
  "read",
  "list",
  "glob",
  "grep",
  "skill",
  "question",
  "subagent",
  "task",
  "todowrite",
  "classify",
  "webfetch",
  "websearch",
  "edit",
  "write",
  "patch",
  "shell",
  "execute",
])

const words = (name: string) =>
  name
    .replace(/([a-z\d])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z\d]+/)
    .filter(Boolean)

/**
 * What the chat did, read from the tool calls it already holds and nothing else: every command, every file made,
 * changed or deleted, and everything that went out to the web or through a connector. Newest first, so the line a
 * person looks for is at the top. Reading, searching and thinking are not things it did and are left out.
 */
export function whatItDid(messages: readonly SessionMessageInfo[]): Did[] {
  const done: Did[] = []

  for (const message of messages) {
    if (message.type !== "assistant") continue

    for (const part of message.content) {
      if (part.type !== "tool" || part.state.status === "streaming") continue

      const input = part.state.input
      const metadata = part.state.metadata ?? {}
      const base = { partID: part.id, messageID: message.id, at: part.time.created }

      for (const fact of factsOf([part])) {
        if (fact.kind === "file") {
          const change = fact.change ?? (created(part) ? "added" : "modified")

          done.push({
            ...base,
            kind: "file",
            change: change === "added" ? "made" : change === "deleted" ? "deleted" : "changed",
            name: fact.path,
            // A script's file was made even when the script that made it failed.
            failed: fact.via === "direct" && fact.status === "error",
          })

          continue
        }

        if (fact.kind !== "call") continue
        const name = fact.name

        if (name === "webfetch" || name === "websearch") {
          const address = typeof input.url === "string" ? input.url : undefined
          const query = typeof input.query === "string" ? input.query : undefined
          const found = address ?? query

          if (found) done.push({ ...base, kind: "web", name: found, failed: fact.failed })

          continue
        }

        if (fact.mode === "run") {
          const command = typeof input.command === "string" ? input.command : undefined
          const steps = Array.isArray(metadata.toolCalls) ? metadata.toolCalls.length : 0
          const script = name === "execute" ? { script: true } : {}

          done.push({
            ...base,
            kind: "command",
            name: command ?? "",
            ...script,
            ...(steps ? { steps } : {}),
            failed: fact.failed,
          })

          continue
        }

        // Every other tool is one of the person's own connectors, which is where things leave the computer.
        if (QUIET.has(toolName(part.name)) || part.name.startsWith("openrho_")) continue
        const sends = words(part.name).some((word) => SENDS.has(word))

        done.push({ ...base, kind: sends ? "send" : "tool", name: part.name, failed: fact.failed })
      }
    }
  }

  // The chat holds its calls oldest first, and the calls within one answer in the order they were made.
  return done.toReversed()
}

/** One page of the list, newest first. */
export function pageOf(done: readonly Did[], page: number): Did[] {
  if (!Number.isInteger(page) || page < 0) return []

  return done.slice(page * DID_PAGE, (page + 1) * DID_PAGE)
}

/** How many pages the list has; one, at least, so an empty chat still shows its page. */
export function pagesOf(done: readonly Did[]): number {
  return Math.max(1, Math.ceil(done.length / DID_PAGE))
}
