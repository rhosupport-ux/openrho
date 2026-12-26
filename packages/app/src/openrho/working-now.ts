import type { SessionMessageAssistant } from "@openrho/client/promise"
import { collapseExecuteCalls } from "@openrho/session-ui/timeline/codemode"
import { toolName } from "@openrho/session-ui/timeline/facts"
import { commandKind } from "@openrho/util/command-kind"
import { file, host, otherTool, ourTool, shortTarget, type OurMark } from "./tool-names"

type Part = SessionMessageAssistant["content"][number]

type Tool = Extract<Part, { type: "tool" }>

/** What the agent does this moment, for the line under a working chat. `since` is when it began, in server time. */
export type WorkingNow =
  /** The connection to the computer is gone; it is being tried again. */
  | { readonly type: "lost" }
  /** No sign of life since then; the computer is being asked for one. */
  | { readonly type: "quiet"; readonly since: number }
  | { readonly type: "asking"; readonly what: "approval" | "answer" }
  /** `lines` counts a file's text as the model writes it. */
  | ({ readonly type: "tool"; readonly since?: number; readonly lines?: number } & ToolWords)
  /** `words` counts the thoughts we were sent. Nobody counts tokens before the model is done. */
  | { readonly type: "thinking"; readonly since?: number; readonly words: number }
  | { readonly type: "answering" }
  /** The model's own door says what the wait is for. */
  | { readonly type: "told"; readonly text: string }
  | { readonly type: "waiting"; readonly since?: number }

export type ToolWords = {
  readonly verb: ToolVerb
  readonly target?: string
  /** The connector a tool of another maker comes from, when its name does not say what it does. */
  readonly connector?: string
  /** Set for a tool of ours. */
  readonly mark?: OurMark
}

export type ToolVerb =
  | "read"
  | "write"
  | "edit"
  | "find"
  | "search"
  | "web"
  | "run"
  /** A command on another computer; `connector` is that computer. */
  | "ssh"
  /** Commands told by what they are for. */
  | "test"
  | "git"
  | "install"
  | "build"
  /** What a command is for, in the agent's own words. */
  | "note"
  | "ask"
  | "skill"
  /** Opens another chat. */
  | "open"
  /** Writes to another chat. */
  | "tell"
  /** Looks something up in the other chats. */
  | "recall"
  | "prepare"
  /** Asks the person whether a connector may be used in this chat. */
  | "may"
  /** A script whose steps cannot be told apart. */
  | "script"
  /** Makes a picture. */
  | "draw"
  /** Changes a picture. */
  | "change"
  /** Looks at a picture. */
  | "look"
  /** Reads the text in a picture. */
  | "readText"
  /** Writes down what a recording says. */
  | "writeDown"
  /** Says something aloud. */
  | "speak"
  /** Makes a 3D model. */
  | "model"
  /** Looks through the person's servers. */
  | "servers"
  /** Looks into what the person keeps as knowledge. */
  | "knowledge"
  /** Puts something on the person's For You page. */
  | "forYou"
  /** Keeps its list of what is to do. */
  | "todo"
  /** Reads the person's own questions, and answers them. */
  | "questions"
  /** Asks the person something. */
  | "askYou"
  /** Asks the person for a password or a key. */
  | "secret"
  /** Makes a video. */
  | "film"
  /** A tool of a connector we do not know, named with the connector it comes from. */
  | "useFrom"
  /** Any other tool, by its own name. */
  | "use"

export function workingNow(input: {
  connected: boolean
  quiet?: number
  blocked?: "approval" | "answer"
  /** The step in progress. Undefined before its first event. */
  step?: Pick<SessionMessageAssistant, "content" | "time">
}): WorkingNow {
  if (!input.connected) return { type: "lost" }

  if (input.quiet !== undefined) return { type: "quiet", since: input.quiet }

  if (input.blocked) return { type: "asking", what: input.blocked }

  const content = input.step?.content ?? []

  // Of several tools at once the newest: it is what changed last.
  const tool = content.findLast(
    (part): part is Tool =>
      part.type === "tool" && (part.state.status === "running" || part.state.status === "streaming"),
  )

  if (tool) return doing(tool)

  const last = content.at(-1)

  if (last?.type === "reasoning" && last.time?.completed === undefined)
    return { type: "thinking", since: last.time?.created, words: words(last.text) }

  if (last?.type === "text" && last.text.trim() && input.step?.time.completed === undefined) {
    const text = told(last.text)

    return text ? { type: "told", text } : { type: "answering" }
  }

  return { type: "waiting", since: input.step?.time.completed ?? input.step?.time.created }
}

/** Lines like "> Colab: Starting your machine." before the first word of the answer: the newest one, without its mark. */
function told(text: string) {
  const lines = text.split("\n").filter((line) => line.trim())

  return lines.every((line) => /^> [^\s:][^:]{0,40}: \S/.test(line))
    ? lines
        .at(-1)
        ?.replace(/^> [^:]+: /, "")
        .trim()
        .replace(/\.$/, "")
    : undefined
}

export const words = (text: string) => text.match(/\S+/g)?.length ?? 0

function doing(tool: Tool): WorkingNow {
  const { state } = tool

  // The call is still being written; a file's name comes first, long before its text ends.
  if (state.status === "streaming") {
    const name = toolName(tool.name)
    const path = /"(?:path|filePath)"\s*:\s*("(?:[^"\\]|\\.)*")/.exec(state.input)?.[1]
    const since = tool.time.created

    return path && (name === "write" || name === "edit")
      ? { type: "tool", verb: name, target: file(JSON.parse(path)), since, lines: state.input.split("\\n").length }
      : { type: "tool", verb: "prepare", since }
  }

  const since = tool.time.ran ?? tool.time.created

  if (tool.name !== "execute") return { type: "tool", ...toolWords(tool.name, state.input), since }
  const call = collapseExecuteCalls(tool).findLast((item) => item.status === "running")

  return { type: "tool", ...(call ? toolWords(call.tool, call.input) : { verb: "prepare" }), since }
}

/** What a call does and to what, as the working line and its row in the chat both say it. */
export function toolWords(raw: string, input: Readonly<Record<string, unknown>>): ToolWords {
  return clean(wordsFor(raw, input))
}

function wordsFor(raw: string, input: Readonly<Record<string, unknown>>): ToolWords {
  const name = toolName(raw)
  const text = (key: string) => (typeof input[key] === "string" && input[key].trim() ? input[key].trim() : undefined)

  if (name === "read" || name === "write" || name === "edit")
    return { verb: name, target: file(text("path") ?? text("filePath")) }

  if (name === "patch") return { verb: "edit" }

  if (name === "webfetch") return { verb: "read", target: host(text("url")) }

  if (name === "websearch") return { verb: "web", target: text("query") }

  if (name === "glob" || name === "list") return { verb: "find", target: text("pattern") ?? file(text("path")) }

  if (name === "grep") return { verb: "search", target: text("pattern") }

  if (name === "shell") return commandWords(text("command"), text("description"))

  if (name === "subagent" || name === "task") return { verb: "ask", target: text("agent") ?? text("subagent_type") }

  if (name === "skill") return { verb: "skill", target: text("id") ?? text("name") }

  if (name === "execute") return { verb: "script" }

  const chat = /^openrho[._]session[._](start|send|search|read)$/.exec(raw)?.[1]

  if (chat === "start") return { verb: "open", target: text("title") }

  if (chat === "send") return { verb: "tell" }

  if (chat) return { verb: "recall", target: text("query") }

  if (name === "connectors_on") return { verb: "may", target: text("name") }

  if (name === "find_tool" || name === "connectors_list") return { verb: "use" }

  // A connector's tool, run by the one that found it.
  if (name === "use_tool") return ourTool(text("name") ?? "", {}) ?? otherTool(text("name") ?? "")

  const mine = ourTool(raw, input)

  if (mine) return mine

  if (/^openrho[._]/.test(raw)) return otherTool(raw.replace(/^openrho[._]/, "").replaceAll(".", "_"))

  return otherTool(raw)
}

function commandWords(command: string | undefined, description: string | undefined): ToolWords {
  if (!command) return { verb: "run" }

  const what = commandKind(command)
  // A long or joined command says little to a person; its own description does. Opened, the step shows the command.
  const said = command.length > 48 || /[;&|<>$\n]/.test(command) ? description : undefined
  const line = (text: string) => said ?? text.split("\n")[0]

  if (!what) return said ? { verb: "note", target: said } : { verb: "run", target: line(command) }

  if (what.kind === "ssh") return { verb: "ssh", target: line(what.rest), connector: what.host }

  return { verb: what.kind, target: line(what.kind === "git" ? what.rest : command) }
}

/** One line, at most about sixty signs, and no key or blob: the same rule for every target. */
function clean(words: ToolWords): ToolWords {
  const target = shortTarget(words.target)

  return target === words.target ? words : { ...words, target }
}
