import type { SessionMessageAssistantTool, SessionMessageInfo } from "@openrho/client/promise"
import { factsOf, toolName } from "@openrho/session-ui/timeline/facts"
import { artifactKind } from "@openrho/util/artifact"

// Folders whose pages and pictures come from a program, not from what the person asked for.
const NOISE = new Set(["node_modules", "coverage", "playwright-report", "test-results"])

/** Absolute paths may pass through any folder; only a path inside the workspace says something by it. */
export function noise(path: string) {
  const parts = path.split(/[\\/]/)

  if (parts.some((part) => NOISE.has(part))) return true

  return !/^([a-z]:)?[\\/]/i.test(path) && parts.some((part) => part.startsWith(".") && !/^\.{1,2}$/.test(part))
}

/** A path with `.` and `..` resolved, without asking the disk: what a path means is decided before it is compared. */
export function normalizePath(path: string) {
  const slashed = path.replace(/\\/g, "/")
  const root = slashed.startsWith("//")
    ? "//"
    : /^[A-Za-z]:\//.test(slashed)
      ? slashed.slice(0, 3)
      : slashed.startsWith("/")
        ? "/"
        : ""
  const parts: string[] = []

  for (const segment of slashed.slice(root.length).split("/")) {
    if (segment === "" || segment === ".") continue

    if (segment === "..") {
      // Above the root there is nothing; a path with no root keeps every step out of where it starts.
      if (parts.length && parts.at(-1) !== "..") parts.pop()
      else if (!root) parts.push("..")

      continue
    }

    parts.push(segment)
  }

  return root + parts.join("/")
}

/** Whether a file is inside the chat's folder. The desktop app shows a page only from there. */
export function inFolder(path: string, directory: string) {
  const plain = (value: string) => value.replaceAll("\\", "/").replace(/\/+$/, "")
  const file = plain(path)

  if (/(^|\/)\.\.(\/|$)/.test(file)) return false

  if (!/^([a-z]:)?\//i.test(file)) return true
  const windows = /^[a-z]:/i.test(file)
  const fold = (value: string) => (windows ? value.toLowerCase() : value)

  return fold(file).startsWith(`${fold(plain(directory))}/`)
}

/** The write tool says in its answer whether the file is new; every other tool records it on the file. */
export function created(tool: SessionMessageAssistantTool) {
  if (toolName(tool.name) !== "write" || tool.state.status !== "completed") return false

  return tool.state.content.some((part) => part.type === "text" && part.text.startsWith("Created file"))
}

/**
 * The page or picture the chat's last turn made, to open beside the chat when the turn ends: the site's front page,
 * else its last new page, else its last new picture. A file that was already there and only changed is not one.
 */
export function madeInLastTurn(messages: readonly SessionMessageInfo[]) {
  const start = messages.findLastIndex((message) => message.type === "user")
  const made = new Set<string>()

  for (const message of messages.slice(start + 1)) {
    if (message.type !== "assistant") continue

    for (const part of message.content) {
      if (part.type !== "tool") continue

      for (const fact of factsOf([part])) {
        if (fact.kind !== "file") continue

        if (fact.change === "deleted") made.delete(fact.path)
        else if (fact.change === "added" || created(part)) made.add(fact.path)
      }
    }
  }

  const files = [...made].filter((path) => !noise(path))
  const pages = files.filter((path) => artifactKind(path) === "html")
  const depth = (path: string) => path.split(/[\\/]/).length

  const front = pages
    .filter((path) => /(^|[\\/])index\.html?$/i.test(path))
    .toSorted((left, right) => depth(left) - depth(right))[0]

  return front ?? pages.at(-1) ?? files.findLast((path) => ["image", "svg"].includes(artifactKind(path)))
}
