import type { ToolVerb, ToolWords } from "./working-now"

/** How one of our own connector's tools is told: what it does, and the input that says what it is about. */
type ToolName = {
  readonly verb: ToolVerb
  /** The input field that holds the target. */
  readonly target?: string
  /** The target is a web address, and its host is what a person reads. */
  readonly host?: boolean
}

/** The tools OpenRho has itself, by their whole name. Dots and dashes in a name count as underscores here. */
const builtIn: Readonly<Record<string, ToolName>> = {
  generate_image: { verb: "draw", target: "prompt" },
  generate_video: { verb: "film", target: "prompt" },
  for_you: { verb: "forYou" },
  todowrite: { verb: "todo" },
  question: { verb: "askYou" },
  question_list: { verb: "questions" },
  request_secret: { verb: "secret" },
  // The chats' own vault: its four tools look, and none of them writes.
  vault_search: { verb: "recall", target: "query" },
  vault_find_sessions: { verb: "recall", target: "query" },
  vault_read_session: { verb: "read", target: "note" },
  vault_recent_handoffs: { verb: "recall", target: "project" },
}

/**
 * The tools of RHOBEAR's connector, without its name in front. Each one single: a tool that is not here is only named,
 * because "servers" may list them or order one, and a person must not read the one for the other.
 */
const connectorTools: Readonly<Record<string, ToolName>> = {
  web_search: { verb: "web", target: "query" },
  web_scrape: { verb: "read", target: "url", host: true },
  image_generate: { verb: "draw", target: "prompt" },
  image_edit: { verb: "change" },
  sight_describe: { verb: "look" },
  sight_read: { verb: "readText" },
  speech_transcribe: { verb: "writeDown", target: "filename" },
  voices_sample: { verb: "speak" },
  shaperho_make: { verb: "model", target: "prompt" },
  asset3d_draft: { verb: "model" },
  asset3d_generate: { verb: "model" },
  servers_list: { verb: "servers" },
  servers_status: { verb: "servers" },
  knowledge_search: { verb: "knowledge", target: "query" },
}

/** The products of ours that have tools of their own on that connector. */
const products: Readonly<Record<string, string>> = { shaperho: "ShapeRho", forge: "ShapeRho", deskrho: "DeskRho" }

/** Our product a connector's tool belongs to; its own mark stands on the step. */
export type OurMark =
  | "vision"
  | "search"
  | "voice"
  | "imagine"
  | "model"
  | "servers"
  | "deskrho"
  | "reviews"
  | "rhobear-mcp"

/** By the first word of the tool's name. One that stands for no product of its own carries the connector's mark. */
const ourMarks = new Map<string, OurMark>([
  ["web", "search"],
  ["image", "imagine"],
  ["sight", "vision"],
  ["speech", "voice"],
  ["voices", "voice"],
  ["shaperho", "model"],
  ["forge", "model"],
  ["asset3d", "model"],
  ["servers", "servers"],
  ["deskrho", "deskrho"],
  ["reviews", "reviews"],
])

/** What one of our own tools does, or nothing when the name is not one of ours. */
export function ourTool(raw: string, input: Readonly<Record<string, unknown>>): ToolWords | undefined {
  const name = raw.replaceAll(/[.-]/g, "_")
  // Its connector comes as "rhobear", or by the name of one part of it, like "rhobear-search".
  const connected = /^rhobear(?:-[a-z0-9-]+)?[._](.+)$/.exec(raw)?.[1].replaceAll(/[.-]/g, "_")
  const known = connected?.replace(/^forge_/, "shaperho_") ?? name
  const table = connected ? connectorTools : builtIn
  const entry = Object.hasOwn(table, known) ? table[known] : undefined

  const family = connected?.split("_")[0] ?? ""
  const mark = connected ? (ourMarks.get(family) ?? "rhobear-mcp") : undefined

  if (entry) return { verb: entry.verb, target: target(entry, input), mark }

  if (!connected) return undefined
  const product = Object.hasOwn(products, family) ? products[family] : undefined

  return product
    ? { verb: "useFrom", target: words(connected.slice(family.length + 1)), connector: product, mark }
    : { verb: "useFrom", target: words(connected), connector: "RHOBEAR", mark }
}

/** What OpenRho's own families are called in front of the dot; they are no connectors. */
const families = new Set(["machine", "automation", "connectors"])

/**
 * "create page from Notion": a tool of a connector we do not know, told by the tool and where it comes from. Only a dot
 * tells the two apart; a name of underscores alone is told whole, for it may be no connector's at all.
 */
export function otherTool(raw: string): ToolWords {
  const [, from, tool] = /^([A-Za-z][\w-]*)\.(\w[\w.-]*)$/.exec(raw) ?? []

  if (!from || !tool || families.has(from)) return raw ? { verb: "use", target: words(raw) } : { verb: "use" }

  return { verb: "useFrom", target: words(tool), connector: capital(from) }
}

/** What a person can read of a value: one line, at most about sixty signs, and never a key or a blob. */
export function shortTarget(value: string | undefined) {
  if (!value) return undefined

  const text = value.replace(/[\s\u0000-\u001f\u007f]+/g, " ").trim()

  if (!text || secret(value, text)) return undefined

  const signs = [...text]

  return signs.length <= 60 ? text : `${signs.slice(0, 59).join("").trimEnd()}…`
}

export const file = (path: string | undefined) => path?.split(/[\\/]/).findLast(Boolean)

export const host = (url: string | undefined) =>
  url && URL.canParse(url) ? new URL(url).host.replace(/^www\./, "") : url

function target(entry: ToolName, input: Readonly<Record<string, unknown>>) {
  const value = entry.target && input[entry.target]

  if (typeof value !== "string" || !value.trim()) return undefined

  return shortTarget(entry.host ? host(value) : value)
}

/** A key, a token, base64, or another value that is not words a person reads. */
function secret(raw: string, text: string) {
  // A real space means words. A blob wrapped at newlines has none, and its digits and padding still give it away.
  const words = / /.test(raw.trim())
  const token = text.replace(/\s/g, "")
  const blob =
    !words &&
    token.length >= 32 &&
    /^[A-Za-z0-9+/=_-]+$/.test(token) &&
    (/[0-9]/.test(token) || /[+/=]/.test(token) || (/[a-z]/.test(token) && /[A-Z]/.test(token)))

  return (
    /^data:/i.test(text) ||
    /^bearer\s/i.test(text) ||
    /^(sk|pk|rk|ghp|gho|ghs|ghu|github_pat|xox[baprs]|akia|asia)[-_]/i.test(text) ||
    /^eyJ[\w-]{8,}\./.test(text) ||
    blob
  )
}

/** "create page" from `create_page`: underscores and dots become spaces, and nothing else changes. */
const words = (text: string) => text.replaceAll(/[._]/g, " ").replaceAll(/\s+/g, " ").trim()

/** "Notion" from `notion`: a name a person reads. */
const capital = (text: string) => {
  const name = words(text)

  return name.charAt(0).toUpperCase() + name.slice(1)
}
