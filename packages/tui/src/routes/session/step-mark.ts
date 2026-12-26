import { commandKind } from "@openrho/util/command-kind"
import { canonicalToolName } from "../../util/tool-display"

// What a step is, as one character before its words: the terminal's own of the hand-drawn signs the app shows
// (rhobear-design parts/step-signs). Each is one column wide and in the common terminal fonts.

const marks = {
  read: "≡",
  write: "+",
  edit: "±",
  find: "⌕",
  search: "≣",
  web: "⊕",
  open: "↗",
  run: "$",
  ssh: "⇢",
  test: "△",
  git: "⌥",
  install: "⇓",
  build: "▦",
  ask: "∷",
  memory: "◎",
  picture: "▣",
  model: "◇",
  film: "▶",
  speak: "♪",
  use: "⌁",
  skill: "✱",
  todo: "□",
  think: "…",
  hand: "?",
  key: "§",
  forYou: "◈",
} as const

const tools = new Map<string, keyof typeof marks>([
  ["read", "read"],
  ["webfetch", "read"],
  ["write", "write"],
  ["edit", "edit"],
  ["patch", "edit"],
  ["glob", "find"],
  ["list", "find"],
  ["grep", "search"],
  ["websearch", "web"],
  ["execute", "run"],
  ["subagent", "ask"],
  ["task", "ask"],
  ["skill", "skill"],
  ["question", "hand"],
  ["connectors_on", "hand"],
  ["todowrite", "todo"],
  ["request_secret", "key"],
  ["for_you", "forYou"],
  ["generate_image", "picture"],
  ["generate_video", "film"],
  ["openrho_session_start", "open"],
  ["openrho_session_send", "ask"],
  ["openrho_session_search", "memory"],
  ["openrho_session_read", "memory"],
  ["vault_search", "memory"],
  ["vault_find_sessions", "memory"],
  ["vault_read_session", "read"],
  ["vault_recent_handoffs", "memory"],
])

/** Our connector's tools, by the first word of their name: what they do, and whose they are. */
const ours = new Map<string, { mark: keyof typeof marks; product: string }>([
  ["web", { mark: "web", product: "Search" }],
  ["image", { mark: "picture", product: "Imagine" }],
  ["sight", { mark: "picture", product: "Vision" }],
  ["speech", { mark: "write", product: "Voice" }],
  ["voices", { mark: "speak", product: "Voice" }],
  ["shaperho", { mark: "model", product: "ShapeRho" }],
  ["forge", { mark: "model", product: "ShapeRho" }],
  ["asset3d", { mark: "model", product: "ShapeRho" }],
  ["servers", { mark: "ssh", product: "Servers" }],
  ["deskrho", { mark: "use", product: "DeskRho" }],
  ["reviews", { mark: "use", product: "Reviews" }],
  ["knowledge", { mark: "memory", product: "RHOBEAR" }],
])

/** A tool of RHOBEAR's connector: its whole name without the connector's, and the product it belongs to. */
export function ourTool(name: string) {
  const tool = /^rhobear(?:-[a-z0-9-]+)?[._](.+)$/.exec(name)?.[1].replaceAll(/[.-]/g, "_")

  return tool ? { tool, ...(ours.get(tool.split("_")[0]) ?? { mark: "use" as const, product: "RHOBEAR" }) } : undefined
}

export function stepMark(name: string, input: Record<string, unknown>) {
  const tool = canonicalToolName(name)

  if (tool === "shell")
    return marks[(typeof input.command === "string" ? commandKind(input.command)?.kind : undefined) ?? "run"]

  return marks[ourTool(name)?.mark ?? tools.get(tool.replaceAll(".", "_")) ?? "use"]
}
