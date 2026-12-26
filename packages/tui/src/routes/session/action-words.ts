import type { RhoState } from "../../component/rho-look"
import { commandKind } from "@openrho/util/command-kind"
import { split } from "@openrho/util/command-words"
import { canonicalToolName } from "../../util/tool-display"
import { ourTool } from "./step-mark"

// The words on an action row, as the Builds app writes them: a verb and an object for the title ("Edited retry.ts"),
// the verb's tense following the state, and a short summary beside it.

type Input = {
  name: string
  input: Record<string, unknown>
  metadata: Record<string, unknown>
  state: RhoState
}

// Verbs an agent starts a command description with, as [doing, done].
const verbs: Record<string, [string, string]> = {
  run: ["Running", "Ran"],
  make: ["Making", "Made"],
  build: ["Building", "Built"],
  push: ["Pushing", "Pushed"],
  pull: ["Pulling", "Pulled"],
  commit: ["Committing", "Committed"],
  install: ["Installing", "Installed"],
  check: ["Checking", "Checked"],
  list: ["Listing", "Listed"],
  show: ["Showing", "Showed"],
  create: ["Creating", "Created"],
  delete: ["Deleting", "Deleted"],
  remove: ["Removing", "Removed"],
  start: ["Starting", "Started"],
  stop: ["Stopping", "Stopped"],
  test: ["Testing", "Tested"],
  find: ["Finding", "Found"],
  get: ["Getting", "Got"],
  fetch: ["Fetching", "Fetched"],
  deploy: ["Deploying", "Deployed"],
  update: ["Updating", "Updated"],
  format: ["Formatting", "Formatted"],
  compile: ["Compiling", "Compiled"],
  move: ["Moving", "Moved"],
  copy: ["Copying", "Copied"],
}

const text = (value: unknown) => (typeof value === "string" ? value : undefined)
const count = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined)
const base = (path: string) => path.split(/[\\/]/).filter(Boolean).at(-1) ?? path
const lower = (value: string) => value.charAt(0).toLowerCase() + value.slice(1)
const active = (state: RhoState) => state === "running" || state === "queued"

/** The verb of a step in the tense of its state. A step the person refused never ran: "Did not edit". */
function tense(state: RhoState, doing: string, done: string, plain: string) {
  if (state === "denied") return `Did not ${plain}`
  return active(state) ? doing : done
}

function join(...parts: (string | undefined)[]) {
  return parts.filter(Boolean).join(" · ")
}

function shell(input: Input) {
  const command = text(input.input.command)?.trim() ?? ""
  const description = text(input.input.description)?.trim()
  const exit = count(input.metadata.exit)
  const ended = !active(input.state) && input.state !== "needs-you" && exit !== undefined ? `Exit ${exit}` : undefined
  const what = commandKind(command)
  // On another computer the row says which one first: that is what a person must not miss. Only when the command is
  // nothing but that: named over a part of a longer one, it would stand for the rest too.
  const parts = split(command)
  if (what?.kind === "ssh" && parts.length === 1 && /^(ssh|scp|sftp|rsync)$/.test(parts[0]?.[0] ?? "")) {
    const there = description ?? what.rest.split("\n")[0]
    const on = (lead: string) => (there ? `${lead} ${what.host}: ${there}` : `${lead} ${what.host}`)
    const title =
      input.state === "needs-you"
        ? on("Asking to run on")
        : input.state === "denied"
          ? on("Did not run on")
          : on(there || active(input.state) ? "On" : "Worked on")

    // A failure leads with the exit, as below.
    return { title, summary: input.state === "failed" ? join(ended, command) : join(command, ended) }
  }
  if (description) {
    const [first = "", ...rest] = description.split(/\s+/)
    const verb = verbs[first.toLowerCase()]
    const title =
      input.state === "needs-you"
        ? `Asking to ${lower(description)}`
        : verb
          ? [tense(input.state, verb[0], verb[1], first.toLowerCase()), ...rest].join(" ")
          : input.state === "denied"
            ? `Did not run: ${description}`
            : description
    return { title, summary: input.state === "failed" ? join(ended) : join(command, ended) }
  }
  const words = command.split(/\s+/)
  const program = words.slice(0, 2)
  const rest = words.slice(program.length).join(" ")
  const title =
    input.state === "needs-you"
      ? `Asking to run ${program.join(" ")}`
      : `${tense(input.state, "Running", "Ran", "run")} ${program.join(" ")}`.trim()
  return { title, summary: join(rest || undefined, ended) }
}

export function actionWords(input: Input): { title: string; summary: string } {
  const path = text(input.input.filePath) ?? text(input.input.path)
  switch (canonicalToolName(input.name)) {
    case "edit":
    case "patch": {
      const file = Array.isArray(input.metadata.files)
        ? (input.metadata.files[0] as Record<string, unknown> | undefined)
        : undefined
      const where = text(file?.relativePath) ?? text(file?.file) ?? path ?? ""
      const added = count(file?.additions)
      const removed = count(file?.deletions)
      const lines = added !== undefined || removed !== undefined ? `+${added ?? 0} −${removed ?? 0}` : undefined
      return {
        title: `${tense(input.state, "Editing", "Edited", "edit")} ${base(where)}`.trim(),
        summary: join(where, lines),
      }
    }
    case "write":
      return {
        title: `${tense(input.state, "Writing", "Wrote", "write")} ${base(path ?? "")}`.trim(),
        summary: path ?? "",
      }
    case "read":
      return {
        title: `${tense(input.state, "Reading", "Read", "read")} ${base(path ?? "")}`.trim(),
        summary: path ?? "",
      }
    case "grep": {
      const matches = count(input.metadata.matches)
      return {
        title:
          `${tense(input.state, "Searching for", "Searched for", "search for")} ${text(input.input.pattern) ?? ""}`.trim(),
        summary:
          active(input.state) || matches === undefined ? "" : `${matches} ${matches === 1 ? "match" : "matches"}`,
      }
    }
    case "glob": {
      const found = count(input.metadata.count)
      return {
        title: `${tense(input.state, "Finding", "Found", "look for")} ${text(input.input.pattern) ?? "files"}`,
        summary: active(input.state) || found === undefined ? "" : `${found} ${found === 1 ? "file" : "files"}`,
      }
    }
    case "webfetch":
      return {
        title: tense(input.state, "Fetching a page", "Fetched a page", "fetch a page"),
        summary: text(input.input.url) ?? "",
      }
    case "websearch":
      return {
        title: tense(input.state, "Searching the web", "Searched the web", "search the web"),
        summary: text(input.input.query) ?? "",
      }
    case "shell":
      return shell(input)
    case "todowrite":
      return { title: tense(input.state, "Updating the plan", "Updated the plan", "update the plan"), summary: "" }
    case "subagent":
      return {
        title: tense(input.state, "Asking a helper", "Asked a helper", "ask a helper"),
        summary: text(input.input.description) ?? "",
      }
    case "skill":
      return {
        title: `${tense(input.state, "Using", "Used", "use")} ${text(input.input.name) ?? "a skill"}`,
        summary: "",
      }
    case "question":
      return { title: "Asked you", summary: "" }
    default: {
      const args = Object.values(input.input)
        .filter((value) => typeof value === "string" || typeof value === "number")
        .join(" ")
        .replace(/\s+/g, " ")
      const our = ourTool(input.name)

      if (our)
        return {
          title: `${tense(input.state, "Using", "Used", "use")} ${our.product}`,
          summary: `${our.tool.replaceAll("_", " ")} ${args}`.trim(),
        }

      return { title: `${tense(input.state, "Calling", "Called", "call")} ${input.name}`, summary: args }
    }
  }
}

/** "0.8 s", "12 s", "1 m 5 s". */
export function actionDuration(ms: number | undefined) {
  if (ms === undefined || !Number.isFinite(ms) || ms < 0) return ""
  const seconds = ms / 1000
  if (seconds < 10) return `${Math.round(seconds * 10) / 10} s`
  if (seconds < 60) return `${Math.round(seconds)} s`
  const whole = Math.round(seconds)
  return `${Math.floor(whole / 60)} m ${whole % 60} s`
}
