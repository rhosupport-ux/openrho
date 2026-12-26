import type { ContextGroupPart } from "@openrho/session-ui/message-part"
import type { JSX } from "solid-js"
import { flattenExecuteParts } from "@openrho/session-ui/timeline/codemode"
import { currentToolMetadata } from "@openrho/session-ui/message/tool-state"
import { toolStopped } from "@openrho/session-ui/timeline/facts"
import { automationMade, keepRunningAsked, type AutomationMade } from "./automation-made"
import { thisComputerMade, type ThisComputerMade } from "./this-computer-made"
import { toolWords, type ToolWords } from "./working-now"

type Tool = Extract<ContextGroupPart, { type: "tool" }>

type Thought = Extract<ContextGroupPart, { type: "reasoning" }>

export type ChatStep = {
  /** The call itself, or one a script made. */
  readonly tool: Tool
  /** The script that made it, which alone keeps what came back. */
  readonly script?: Tool
  readonly words: ToolWords
  readonly outcome: "done" | "failed" | "refused" | "stopped" | "code" | "late"
  /** The code a command ended with, when that is not 0. Not always a failure: `grep` says 1 for nothing found. */
  readonly code?: number
  /** How long it took, where that is known: a script only says how long all its calls took together. */
  readonly time?: number
  /** Lines of the file it wrote. */
  readonly lines?: number
}

export type ChatItem =
  | { readonly type: "thoughts"; readonly thoughts: Thought[] }
  | { readonly type: "step"; readonly step: ChatStep }
  /** An automation the agent made: its card stays in the chat, also when the steps fold. */
  | { readonly type: "automation"; readonly automation: AutomationMade }
  /** A person asked to keep a chat running: the card to press stays, also when the steps fold. */
  | { readonly type: "keepRunning"; readonly sessionID: string }
  /** A computer that cannot carry the work: its card stays in the chat, also when the steps fold. */
  | { readonly type: "thisComputer"; readonly made: ThisComputerMade }
  | { readonly type: "other"; readonly render: () => JSX.Element }

/** What a run of steps shows, in order: thoughts in a row as one, a script as the calls it made. */
export function chatItems(parts: readonly ContextGroupPart[]): ChatItem[] {
  const items: ChatItem[] = []
  const written = new Set<string>()

  for (const part of parts) {
    if (part.type === "tool") {
      for (const step of steps(part)) {
        const made = step.outcome === "done" && automationMade(step.tool)

        if (made) {
          items.push({ type: "automation", automation: made })
          continue
        }

        const keep = step.outcome === "done" && keepRunningAsked(step.tool)

        if (keep) {
          items.push({ type: "keepRunning", sessionID: keep })
          continue
        }

        const computer = step.outcome === "done" && thisComputerMade(step.tool)

        if (computer) {
          items.push({ type: "thisComputer", made: computer })
          continue
        }

        const path = step.tool.state.status !== "streaming" && step.tool.state.input.path

        if (typeof path === "string" && (step.words.verb === "write" || step.words.verb === "edit")) written.add(path)
        items.push({ type: "step", step })
      }

      continue
    }

    if (part.type === "reasoning") {
      const last = items.at(-1)

      if (part.streaming) continue

      if (last?.type === "thoughts") last.thoughts.push(part)
      else items.push({ type: "thoughts", thoughts: [part] })

      continue
    }

    // The model is told its scratchpad is empty; that says nothing to a person.
    if (part.type === "notice" && part.notice === "repl-reset") continue

    // The line of the call that changed the file already says so.
    if (part.type === "file" && written.has(part.file.path)) continue
    items.push({ type: "other", render: part.render })
  }

  return items
}

/** The finished steps of one call. A running one is the working line's. */
function steps(tool: Tool): ChatStep[] {
  if (tool.name !== "execute") return isDone(tool) ? [step(tool, tool.time)] : []
  const calls = flattenExecuteParts(tool, false)

  if (!calls.flattened) return isDone(tool) ? [step(tool, tool.time)] : []
  const alone = calls.parts.length === 1 ? tool.time : undefined

  return calls.parts.flatMap((part) => (isDone(part.content) ? [{ ...step(part.content, alone), script: tool }] : []))
}

const isDone = (tool: Tool) => tool.state.status === "completed" || tool.state.status === "error"

function outcome(tool: Tool): Pick<ChatStep, "outcome" | "code"> {
  if (tool.state.status === "error") {
    if (toolStopped(tool)) return { outcome: "stopped" }
    // The person said no on the card, or a rule of theirs did.
    return { outcome: tool.state.error.type === "permission.rejected" ? "refused" : "failed" }
  }

  const { exit, timeout, error } = currentToolMetadata(tool)

  // A script that broke still answers the model with what went wrong.
  if (tool.name === "execute" && error === true) return { outcome: "failed" }

  if (tool.name !== "shell") return { outcome: "done" }

  if (timeout === true) return { outcome: "late" }

  return typeof exit === "number" && exit !== 0 ? { outcome: "code", code: exit } : { outcome: "done" }
}

function step(tool: Tool, time: Tool["time"] | undefined): ChatStep {
  const input = tool.state.status === "streaming" ? {} : tool.state.input
  const words = toolWords(tool.name, input)
  const content = words.verb === "write" && typeof input.content === "string" ? input.content : undefined

  return {
    tool,
    words,
    ...outcome(tool),
    time: time?.completed === undefined ? undefined : time.completed - (time.ran ?? time.created),
    lines: content === undefined ? undefined : content.replace(/\n$/, "").split("\n").length,
  }
}

/** From the start of the first step to the end of the last. */
export function stepsTime(steps: readonly ChatStep[]) {
  const ends = steps.flatMap((step) => step.tool.time.completed ?? [])

  if (ends.length !== steps.length || !ends.length) return undefined

  return Math.max(...ends) - Math.min(...steps.map((step) => step.tool.time.created))
}
