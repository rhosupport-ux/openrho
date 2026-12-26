import { Locale } from "./locale"
import { canonicalToolName, finiteNumber, webSearchProviderLabel } from "./tool-display"
import { Guard } from "@openrho/schema/guard"

type Dict = Record<string, unknown>

export type PermissionPresentation = {
  icon: string
  title: string
  lines: string[]
  diff?: string
  patch?: string
  file?: string
}

export type PermissionPresentationInput = {
  action: string
  resources: ReadonlyArray<unknown>
  metadata?: unknown
  input?: unknown
  toolMetadata?: unknown
}

export function permissionPresentation(
  source: PermissionPresentationInput,
  formatPath: (value: string) => string = (value) => value,
): PermissionPresentation {
  const action = canonicalToolName(source.action)
  const input = normalizeInput(action, source.input)
  const metadata = { ...dict(source.toolMetadata), ...dict(source.metadata) }
  const resources = source.resources.filter((item): item is string => typeof item === "string")
  const guard = dict(metadata.guard)
  const reader = privateReader(guard)

  if (Array.isArray(guard.findings) && guard.findings.length > 0) {
    const findings = guard.findings.map(dict)
    const command = text(guard.command)
    return {
      icon: "!",
      title: `The agent wants to ${findings.map((item) => text(item.title)).join(", and to ")}`,
      lines: [
        ...(command
          ? [`$ ${command}`]
          : // A connector's payment: its resource is only "*", and the person must see what and to whom.
            findings.some((item) => item.kind === "money") && Object.keys(dict(metadata.input)).length > 0
            ? Object.entries(dict(metadata.input)).map(
                ([key, value]) => `${key}: ${typeof value === "string" ? value : JSON.stringify(value)}`,
              )
            : resources.map((item) => `- ${item}`)),
        ...findings.flatMap((item) => (item.kind === "big" && item.big ? bigJob(dict(item.big)) : [])),
        ...(text(guard.why) ? [`Why: ${text(guard.why)}`] : []),
        ...(reader ? [reader] : []),
        `Undo: ${findings.some((item) => item.undo === "no") ? "no" : findings.every((item) => item.undo === "yes") ? "yes" : "not known"}`,
      ],
    }
  }

  if (reader) {
    const command = text(guard.command)
    const named = resources.filter((item) => item !== "*")
    return {
      icon: "!",
      title: reader,
      lines: [
        ...(command ? [`$ ${command}`] : named.length ? named.map((item) => `- ${item}`) : [`Tool: ${source.action}`]),
        ...(text(guard.why) ? [`Why: ${text(guard.why)}`] : []),
        "This is the first time in this chat. It is asked once.",
      ],
    }
  }

  if (action === "edit") {
    const file = text(input.path) || resources[0] || ""
    const first = dict(Array.isArray(metadata.files) ? metadata.files[0] : undefined)
    const diff = text(first.patch) || text(first.diff) || text(metadata.diff) || undefined
    return {
      icon: "→",
      title: `Edit ${formatPath(file)}`,
      lines: [],
      diff,
      patch: diff ? undefined : text(input.patchText) || undefined,
      file,
    }
  }

  if (action === "read" || action === "list") {
    const value = text(input.path) || resources[0] || ""
    const title = action === "read" ? "Read" : "List"
    return {
      icon: "→",
      title: `${title} ${formatPath(value)}`,
      lines: value ? [`Path: ${formatPath(value)}`] : [],
    }
  }

  if (action === "glob" || action === "grep") {
    const pattern = text(input.pattern) || resources[0] || ""
    const title = action === "glob" ? "Glob" : "Grep"
    return {
      icon: "✱",
      title: `${title} "${pattern}"`,
      lines: pattern ? [`Pattern: ${pattern}`] : [],
    }
  }

  if (action === "shell") {
    const command = text(input.command)
    return {
      icon: "#",
      title: "Shell command",
      lines: command ? [`$ ${command}`] : resources.map((item) => `- ${item}`),
    }
  }

  if (action === "subagent") {
    const agent = text(input.agent) || "general"
    const description = text(input.description)
    return {
      icon: "#",
      title: `${Locale.titlecase(agent)} Subagent`,
      lines: description ? [`◉ ${description}`] : [],
    }
  }

  if (action === "webfetch") {
    const url = text(input.url) || text(metadata.url)
    return {
      icon: "%",
      title: `WebFetch ${url}`,
      lines: url ? [`URL: ${url}`] : [],
    }
  }

  if (action === "websearch") {
    const query = text(input.query) || text(metadata.query)
    const title = webSearchProviderLabel(metadata.provider)
    return {
      icon: "◈",
      title: query ? `${title} "${query}"` : title,
      lines: query ? [`Query: ${query}`] : [],
    }
  }

  if (action === "lsp") {
    const file = text(input.path)
    const operation = text(input.operation) || "request"
    const line = finiteNumber(input.line)
    const character = finiteNumber(input.character)
    const position = line !== undefined && character !== undefined ? `${line}:${character}` : undefined
    return {
      icon: "→",
      title: `LSP ${operation}${file ? ` ${formatPath(file)}${position ? `:${position}` : ""}` : ""}`,
      lines: [
        ...(input.operation ? [`Operation: ${operation}`] : []),
        ...(file ? [`Path: ${formatPath(file)}`] : []),
        ...(position ? [`Position: ${position}`] : []),
      ],
    }
  }

  if (action === "external_directory") {
    const raw = text(metadata.parentDir) || text(metadata.filepath) || resources[0] || ""
    const directory = wildcardDirectory(raw)
    return {
      icon: "←",
      title: `Access external directory ${formatPath(directory)}`,
      lines: resources.map((item) => `- ${item}`),
    }
  }

  if (action === "artifact_publish") {
    return {
      icon: "↑",
      title: `Publish "${text(metadata.title)}" to ${text(metadata.destination)} (${text(metadata.visibility)})`,
      lines: [],
    }
  }

  if (action === "doom_loop") {
    return {
      icon: "⟳",
      title: "Continue after repeated failures",
      lines: ["This keeps the session running despite repeated failures."],
    }
  }

  return {
    icon: "⚙",
    title: `Call tool ${source.action}`,
    lines: [`Tool: ${source.action}`],
  }
}

const MADE: Record<string, [string, string]> = {
  picture: ["picture", "pictures"],
  video: ["video", "videos"],
  part: ["3D part", "3D parts"],
  voice: ["voice", "voices"],
  transcript: ["transcript", "transcripts"],
}

/** What a big job will use, what it costs, which purse pays and what is left there, as the app's card says it. */
function bigJob(big: Dict) {
  const helpers = finiteNumber(big.helpers)
  const price = finiteNumber(big.price)
  const made = (big.makes ? [big, ...(Array.isArray(big.also) ? big.also.map(dict) : [])] : []).flatMap((item) => {
    const words = MADE[text(item.makes)]
    if (!words) return []
    const pieces = finiteNumber(item.pieces)
    if (pieces === undefined) return [`${words[1]} as many as it finds`]
    return [`${pieces} ${words[pieces === 1 ? 0 : 1]}`]
  })
  const pays: Record<string, string> = {
    plan: "your plan",
    credit: "your RHOBEAR credit",
    key: `your own key at ${text(big.provider) || "RHOBEAR"}`,
    local: "free on this computer",
  }
  const left = leftOver(big)
  return [
    ...(helpers !== undefined
      ? [`Helpers: ${helpers}`]
      : big.loop === true
        ? ["Helpers: as many as it finds, in a loop"]
        : []),
    ...(made.length ? [`Makes: ${made.join(", ")}`] : []),
    price === undefined
      ? "Price: not known"
      : `Price: about $${price.toFixed(price < 0.1 ? 3 : 2)}${big.atLeast === true ? ", or more" : ""}`,
    `Pays: ${
      big.planFirst === true
        ? "your plan until it is used up, then your RHOBEAR credit"
        : (pays[text(big.purse)] ?? "not known right now")
    }`,
    ...(left ? [`Left: ${left}`] : []),
  ]
}

/** What is left in the purse, or who does not say. Nothing is counted on this computer. */
function leftOver(big: Dict) {
  if (big.purse === "local") return undefined
  const left = finiteNumber(big.left)
  if (left === undefined) return `not said by ${(big.purse === "key" && text(big.provider)) || "RHOBEAR"}`
  if (big.unit === "calls") return `${left} of ${finiteNumber(big.calls) ?? left} plan calls`
  if (big.unit === "credits") return `${left} plan credits`
  return `$${left.toFixed(2)}`
}

function wildcardDirectory(value: string) {
  const wildcard = value.indexOf("*")
  if (wildcard === -1) return value
  const prefix = value.slice(0, wildcard)
  if (/^[\\/]+$/.test(prefix) || /^[A-Za-z]:[\\/]$/.test(prefix)) return prefix
  return prefix.replace(/[\\/]+$/, "")
}

const PRIVATE: Record<string, string> = {
  mail: "Your mail",
  keys: "A key file",
  server: "A server's content",
}

/** Whose model would read one of the person's own private things, when that is what they are asked. */
function privateReader(guard: Dict) {
  const own = dict(guard.private)
  const what = PRIVATE[text(own.what)]
  if (!what) return undefined
  const model = text(own.model)
  if (!model) return `${what} will be read by a model this computer cannot name`
  return `${what} will be read by ${model} through ${text(own.provider)}`
}

/** One of the big things a person is asked about whatever the rules say: "always" holds for the chat it is asked in. */
export function permissionGuarded(input: { metadata?: unknown }) {
  return Array.isArray(dict(dict(input.metadata).guard).findings)
}

/** Whether a standing yes would hold for anything: whose model reads a private thing is told once and leaves none. */
export function permissionAlways(input: { save?: ReadonlyArray<string>; metadata?: unknown }) {
  const findings = dict(dict(input.metadata).guard).findings
  if (!Array.isArray(findings)) return (input.save?.length ?? 0) > 0
  // Money is asked each time, and so is a big job that may spend or has no whole price.
  return (
    findings.length > 0 &&
    !findings.some((value) => {
      const item = dict(value)
      return item.kind === "money" || (item.kind === "big" && !Guard.holds(dict(item.big) as Guard.Big))
    })
  )
}

/** The answers a request offers, in the order they are shown and `walkAnswers` goes: No first, the widest yes last. */
export function permissionChoices(input: { save?: ReadonlyArray<string>; metadata?: unknown }) {
  const guarded = permissionGuarded(input)
  return (["reject", "once", "always"] as const)
    .filter((decision) => decision !== "always" || permissionAlways(input))
    .map((decision) => ({ decision, label: permissionOptionLabel(decision, guarded) }))
}

export function permissionAlwaysLines(input: {
  action: string
  save?: ReadonlyArray<string>
  metadata?: unknown
}): string[] {
  if (permissionGuarded(input)) {
    const findings = dict(dict(input.metadata).guard).findings
    return [
      "Allowed in this chat from now on:",
      ...(Array.isArray(findings) ? findings.map((item) => `- ${text(dict(item).allows)}`) : []),
    ]
  }
  const save = input.save ?? []
  if (save.length === 1 && save[0] === "*") {
    return [`This will always allow ${input.action} for this project.`]
  }
  return ["This will always allow the following patterns for this project.", ...save.map((item) => `- ${item}`)]
}

export function permissionOptionLabel(option: "once" | "always" | "reject" | "confirm" | "cancel", guarded = false) {
  if (guarded && option === "once") return "Yes, once"
  if (guarded && option === "always") return "Yes, in this chat"
  if (guarded && option === "reject") return "No"
  if (option === "once") return "Allow"
  if (option === "always") return "Always allow"
  if (option === "reject") return "Deny"
  if (option === "confirm") return "Confirm"
  return "Cancel"
}

function normalizeInput(action: string, value: unknown): Dict {
  const input = dict(value)
  const path = text(input.path) || text(input.filePath) || text(input.filepath)
  const agent = text(input.agent) || text(input.subagent_type)
  return {
    ...input,
    ...(["read", "edit", "list", "lsp"].includes(action) && path ? { path } : {}),
    ...(action === "subagent" && agent ? { agent } : {}),
  }
}

function dict(value: unknown): Dict {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {}
  return value as Dict
}

function text(value: unknown) {
  return typeof value === "string" ? value : ""
}
