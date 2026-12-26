import type { SessionMessageAssistant, SessionMessageInfo } from "@openrho/client/promise"
import { factsOf, summarize, type Fact } from "@openrho/session-ui/timeline/facts"
import { Patch } from "@openrho/util/patch"
import { containsDirectory, sameDirectory } from "@openrho/util/path"
import { Predicate, Result } from "effect"

/** The names the engine reads in a project folder, which the offer writes. */
const INSTRUCTION_NAMES = ["AGENTS.md", "CLAUDE.md"] as const

/** How many runs must have finished here, and how many files the agent must have read or changed. */
export const RUNS = 3

export const FILES = 8

/** What the app remembers of a chat's and a project's Not Now. A project that said it twice is quiet for good. */
export type NotesQuiet = {
  readonly chats: readonly string[]
  readonly projects: Readonly<Record<string, number>>
}

export type NotesInput = {
  /** The project the chat stands in, undefined outside one. */
  readonly project: string | undefined
  /** The chat is a helper's chat. */
  readonly helper: boolean
  /** The chat is working now, retrying a provider included. */
  readonly working: boolean
  /** No pull request card, error or question stands under the answer. */
  readonly free: boolean
  /** The engine could read the instruction files. */
  readonly readable: boolean
  /** No instruction file in the chat's folder; undefined while that is not known. */
  readonly missing: boolean | undefined
  /** The folders the notes are looked for in: the chat's, and each one above it up to the project's. */
  readonly folders?: readonly string[]
  /** The server's `full_codemode` flag: the offer counts what the timeline counts, and nothing more. */
  readonly scriptDiffs?: boolean
  readonly scriptSteps?: boolean
  readonly sessionID: string
  readonly quiet: NotesQuiet
}

export type NotesProgress = { readonly runs: number; readonly files: number; readonly written: boolean }

/** The folder to ask about: the first free moment, once per chat, and never while the chat works, in a helper's chat
 * or outside a project. */
export function notesAsk(input: {
  helper: boolean
  working: boolean
  project: string | undefined
  directory: string | undefined
  asked: string | undefined
}) {
  if (input.helper || input.asked || input.working || !input.project || !input.directory) return undefined

  return input.directory
}

/**
 * The runs that finished, the distinct files the agent really read or changed, and whether a run in the loaded
 * messages wrote an instruction file in one of `folders`.
 */
export function notesProgress(
  messages: readonly SessionMessageInfo[],
  options: { folders?: readonly string[]; scriptDiffs?: boolean; scriptSteps?: boolean } = {},
): NotesProgress {
  const runs = messages.filter((message) => message.type === "idle" && message.outcome === "succeeded").length
  const parts = messages.flatMap((message) => (message.type === "assistant" ? message.content : []))
  const facts = factsOf(parts, options.scriptDiffs ?? true, options.scriptSteps ?? false).filter(happened)
  const summary = summarize(facts)
  const folders = options.folders?.map(normalizePath)

  return {
    runs,
    files: new Set([...summary.readFiles, ...summary.files]).size,
    written:
      facts.some((fact) => wroteInstruction(fact, folders)) || parts.some((part) => namedInstruction(part, folders)),
  }
}

/** Only what happened: a failed call read and changed nothing, while a script keeps the changes it made before it failed. */
function happened(fact: Fact) {
  if (fact.kind === "call") return !fact.failed && !fact.stopped

  if (fact.kind === "file") return fact.via === "script" || fact.status === "completed"

  return true
}

/** Whether a fact wrote an instruction file in one of the folders the engine reads for this chat. */
function wroteInstruction(fact: Fact, folders: readonly string[] | undefined) {
  if (fact.kind !== "file" || fact.change === "deleted") return false

  return instruction(fact.path, folders)
}

/** A patch that names the notes in its own text, for a record that lists no files. */
function namedInstruction(part: SessionMessageAssistant["content"][number], folders: readonly string[] | undefined) {
  if (part.type !== "tool" || part.name !== "patch" || part.state.status !== "completed") return false
  const patch = part.state.input.patchText

  if (!Predicate.isString(patch)) return false

  const hunks = Patch.parse(patch)

  if (Result.isFailure(hunks)) return false

  // A move writes the file it names second: the path it leaves is no longer the notes, and the path it reaches is.
  return hunks.success.some((hunk) => {
    if (hunk.type === "delete") return false

    return instruction(hunk.type === "add" ? hunk.path : (hunk.movePath ?? hunk.path), folders)
  })
}

/** Whether a written path is one of the notes the engine reads for this chat: its name, in one of its folders. */
function instruction(path: string, folders: readonly string[] | undefined) {
  if (!isInstruction(path)) return false

  if (!folders?.length) return true

  const folder = parentOf(normalizePath(resolvePath(path, folders[0])))

  return folders.some((candidate) => sameDirectory(candidate, folder))
}

/**
 * Whether a path names one of the files the engine reads. The names are exact: a computer that ignores case finds
 * `agents.md` when it is asked for `AGENTS.md`, so the folder itself says whether the notes are there.
 */
export function isInstruction(path: string) {
  const name = path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1)

  return INSTRUCTION_NAMES.some((expected) => name === expected)
}

const windowsPath = (path: string) => path[1] === ":" || path.startsWith("\\\\")

/** The folder a path stands in, by the rules of the computer it came from: a drive or a share reads both separators. */
function parentOf(path: string) {
  const trimmed = path.replace(/[\\/]+$/, "")

  if (trimmed === "") return "/"

  if (/^[A-Za-z]:$/.test(trimmed)) return `${trimmed}\\`

  // A share root has no folder above it.
  if (/^\\\\[^\\/]+[\\/][^\\/]+$/.test(trimmed)) return trimmed

  const index = windowsPath(trimmed)
    ? Math.max(trimmed.lastIndexOf("/"), trimmed.lastIndexOf("\\"))
    : trimmed.lastIndexOf("/")

  if (index < 0) return ""

  if (index === 0) return "/"

  const folder = trimmed.slice(0, index)

  return /^[A-Za-z]:$/.test(folder) ? `${folder}\\` : folder
}

/** A tool's path, made absolute against the chat's folder when it is relative. */
function resolvePath(path: string, directory: string) {
  if (/^(?:[\\/]|[A-Za-z]:[\\/])/.test(path)) return path

  return `${directory.replace(/[\\/]+$/, "")}${windowsPath(directory) ? "\\" : "/"}${path.replace(/^\.[\\/]/, "")}`
}

/** A path with `.` and `..` resolved lexically, by the rules of the computer it came from: a drive or a share is the
 * floor, so `..` above it stays there. Nothing else in the path changes. */
function normalizePath(path: string) {
  const windows = windowsPath(path)
  const separator = windows ? "\\" : "/"
  const parts = path.split(windows ? /[\\/]/ : "/")

  const floor = windows
    ? windowsFloor(parts)
    : path.startsWith("/")
      ? { prefix: "/", skip: 0 }
      : { prefix: "", skip: 0 }

  const stack: string[] = []

  for (const part of parts.slice(floor.skip)) {
    if (part === "" || part === ".") continue

    if (part !== "..") {
      stack.push(part)
      continue
    }

    if (stack.length > 0 && stack.at(-1) !== "..") stack.pop()
    else if (!floor.prefix) stack.push(part)
  }

  const rest = stack.join(separator)

  if (!floor.prefix) return rest

  return rest ? `${floor.prefix}${floor.prefix.endsWith(separator) ? "" : separator}${rest}` : floor.prefix
}

/** The part of a Windows path that `..` cannot climb above: a drive, or a share. */
function windowsFloor(parts: readonly string[]) {
  if (/^[A-Za-z]:$/.test(parts[0] ?? "")) return { prefix: `${parts[0]}\\`, skip: 1 }

  if (parts[0] === "" && parts[1] === "" && parts[2] && parts[3])
    return { prefix: `\\\\${parts[2]}\\${parts[3]}`, skip: 4 }

  return { prefix: "", skip: 0 }
}

/** The chat's folder and each one above it up to the project's own: the engine reads the notes in all of them. */
export function notesFolders(directory: string, root: string | undefined): string[] {
  const here = normalizePath(directory)

  if (!root) return [here]

  const project = normalizePath(root)

  if (!containsDirectory(project, here)) return [here, project]

  if (sameDirectory(here, project)) return [here]

  const parent = parentOf(here)

  if (sameDirectory(parent, here)) return [here]

  return [here, ...notesFolders(parent, project)]
}

/** Nothing under the answer comes first: a pull request card, a made file, a question or an error. Until the pushed
 * branches are looked at, a pull request card may still come, so the offer waits. */
export function notesFree(input: { question: boolean; pull: boolean; made: boolean; known: boolean; failed: boolean }) {
  return input.known && !input.question && !input.pull && !input.made && !input.failed
}

/** Whether the offer stands: every condition must hold, and the transcript is read only once they do. */
export function notesOffer(input: NotesInput, messages: () => readonly SessionMessageInfo[]) {
  if (!input.project || input.helper || input.working || !input.free || !input.readable) return false

  if (input.missing !== true) return false

  if (quietFor(input.quiet, input.sessionID, input.project)) return false

  const progress = notesProgress(messages(), {
    folders: input.folders,
    scriptDiffs: input.scriptDiffs,
    scriptSteps: input.scriptSteps,
  })

  return !progress.written && progress.runs >= RUNS && progress.files >= FILES
}

/** Quiet in this chat, or quiet for good after a second Not Now in the project. */
export function quietFor(quiet: NotesQuiet, sessionID: string, project: string) {
  return quiet.chats.includes(sessionID) || (quiet.projects[project] ?? 0) >= 2
}

export function notNow(quiet: NotesQuiet, sessionID: string, project: string): NotesQuiet {
  return {
    chats: quiet.chats.includes(sessionID) ? [...quiet.chats] : [...quiet.chats, sessionID],
    projects: { ...quiet.projects, [project]: (quiet.projects[project] ?? 0) + 1 },
  }
}

export function neverForProject(quiet: NotesQuiet, project: string): NotesQuiet {
  return { chats: [...quiet.chats], projects: { ...quiet.projects, [project]: 2 } }
}
