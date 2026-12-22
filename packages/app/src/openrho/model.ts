import type { TimelineDetail } from "@opencode/session-ui/timeline/detail"
import { loopbackOrigin } from "@/runtime/server/loopback"

/**
 * What OpenRho's screens say about a chat and its tool calls (the Builds app v2 desktop mockups, renamed OpenRho).
 * Pure: the components feed it OpenCode's own session, permission and message data.
 */

/** Where Servers are bought until the in-app Servers screen lands. */
export const SERVERS_URL = "https://api.rhobear.ai/buy/servers"

/** Where OpenRho's documentation lives. */
export const DOCS_URL = "https://rhobear.ai/docs"

/** Where feedback and support requests go. */
export const SUPPORT_URL = "https://rhobear.ai/support"

/** Where API credit is added. */
export const API_URL = "https://api.rhobear.ai/buy/api"

/** Which harness a chat is: rho, or a Claude or Codex sign-in. Other harnesses are add-ons, never built in. */
export function agentName(providerID: string | undefined) {
  if (providerID === "claude-agent") return "Claude"
  if (providerID === "chatgpt" || providerID === "openai-subscription") return "Codex"
  return "rho"
}

export type ChatState = "working" | "needs-you" | "new" | "idle" | "ended" | "unavailable"

/** The i18n key of each state a chat or a step shows. */
export const STATE_KEY: Record<ChatState | "done" | "running" | "failed", string> = {
  working: "openrho.state.working",
  "needs-you": "openrho.state.needsYou",
  new: "openrho.state.new",
  idle: "openrho.state.idle",
  ended: "openrho.state.ended",
  unavailable: "openrho.state.unavailable",
  done: "openrho.state.done",
  running: "openrho.state.running",
  failed: "openrho.state.failed",
}

/** One state per chat row; the most urgent wins. */
export function chatState(input: {
  running: boolean
  needsYou: boolean
  unread: boolean
  ended: boolean
  machineOff: boolean
}): ChatState {
  if (input.machineOff) return "unavailable"
  if (input.needsYou) return "needs-you"
  if (input.running) return "working"
  if (input.unread) return "new"
  if (input.ended) return "ended"
  return "idle"
}

type Kind = { icon: string; title: string; summary: (input: Record<string, unknown>) => string }

const text = (value: unknown) => (typeof value === "string" ? value : "")
const file = (input: Record<string, unknown>) =>
  text(input.filePath ?? input.path)
    .split(/[\\/]/)
    .pop() ?? ""
const lines = (value: unknown) =>
  typeof value === "string" && value ? ` · ${value.replace(/\n$/, "").split("\n").length} lines` : ""

const SEARCH: Kind = {
  icon: "search",
  title: "openrho.tool.search",
  summary: (input) => text(input.query ?? input.pattern ?? input.description),
}
const KINDS: Record<string, Kind> = {
  websearch: SEARCH,
  grep: SEARCH,
  glob: SEARCH,
  list: SEARCH,
  codesearch: SEARCH,
  read: { icon: "files", title: "openrho.tool.read", summary: file },
  write: { icon: "files", title: "openrho.tool.write", summary: (input) => file(input) + lines(input.content) },
  edit: { icon: "files", title: "openrho.tool.edit", summary: file },
  patch: { icon: "files", title: "openrho.tool.edit", summary: file },
  bash: {
    icon: "shell",
    title: "openrho.tool.command",
    summary: (input) => text(input.description) || text(input.command),
  },
  webfetch: { icon: "chrome", title: "openrho.tool.page", summary: (input) => text(input.url) },
  task: { icon: "rho", title: "openrho.tool.subagent", summary: (input) => text(input.description) },
  subagent: { icon: "rho", title: "openrho.tool.subagent", summary: (input) => text(input.description) },
  todowrite: { icon: "files", title: "openrho.tool.plan", summary: () => "" },
  question: { icon: "rho", title: "openrho.tool.question", summary: () => "" },
  skill: { icon: "core", title: "openrho.tool.skill", summary: (input) => text(input.name) },
}

/** A tool call as a card (its title an i18n key, or the raw name of a tool we don't know): our MCPs by their product (imagine_*, search_*, forge_*), OpenCode's built-ins by kind. */
export function toolCard(tool: {
  name: string
  input: Record<string, unknown>
  status: "streaming" | "running" | "completed" | "error"
}) {
  const product = tool.name.split(/[_.:]/)[0]
  const kind =
    (Object.hasOwn(KINDS, tool.name) ? KINDS[tool.name] : undefined) ??
    (product === "imagine"
      ? {
          icon: "imagine",
          title: "openrho.tool.imagine",
          summary: (input: Record<string, unknown>) => text(input.prompt),
        }
      : undefined) ??
    (product === "forge"
      ? { icon: "forge", title: "openrho.tool.forge", summary: (input: Record<string, unknown>) => text(input.prompt) }
      : undefined)
  const state = tool.status === "completed" ? "done" : tool.status === "error" ? "failed" : "running"
  if (!kind) return { icon: "core", title: { text: tool.name }, summary: "", state } as const
  return { icon: kind.icon, title: { key: kind.title }, summary: kind.summary(tool.input), state } as const
}

/** OpenCode's inbox status of a chat, in the mockup's words. */
export function inboxState(
  status: "approval" | "input" | "working" | "failed" | "done" | "ready",
): ChatState | "failed" {
  if (status === "approval" || status === "input") return "needs-you"
  if (status === "working") return "working"
  if (status === "failed") return "failed"
  if (status === "done") return "new"
  return "idle"
}

/**
 * The sidebar's account meter. The app has no RHOBEAR session of its own (core keeps it), so it reads what is
 * left, of the plan or of the API credit, from the name the RHOBEAR provider gives itself.
 */
export function accountMeter(providerName: string | undefined) {
  const plan = providerName?.match(/^RHOBEAR · ([\d,]+) plan credits left$/)?.[1]
  if (plan) return { kind: "plan", credit: plan, empty: plan === "0" } as const
  const credit = providerName?.match(/^RHOBEAR · (\$\d+(?:\.\d+)?) left$/)?.[1]
  if (!credit) return undefined
  return { kind: "credit", credit, empty: Number(credit.slice(1)) <= 0 } as const
}

/** How OpenRho's thread shows a turn (builds-2): every step its own card, closed until opened. */
export const OPENRHO_TIMELINE: TimelineDetail = {
  shell: { placement: "separate", details: "collapsed" },
  edit: { placement: "separate", details: "collapsed" },
  thinking: { placement: "separate", details: "collapsed" },
  subagents: { placement: "separate" },
  notices: { placement: "separate" },
  tools: { placement: "separate" },
  commentary: { placement: "separate" },
}

/** Where plans are bought. */
export const PLANS_URL = "https://api.rhobear.ai/buy"

/** Whether a turn failed because the account ran out of credit (core's wording of the gateway's 402). */
export function outOfCredit(message: string) {
  return message.includes("Your RHOBEAR balance has run out")
}

// These ask the person something or track work in place, so they keep OpenCode's own rows.
const OWN = new Set(["question", "request_secret", "todowrite", "subagent", "task"])

/**
 * How OpenRho draws a tool call: OpenCode's row (outside the frame, a tool that asks the person something, or a
 * code-mode script, whose row lists its calls, output, runtime error and code), or a card that opens on OpenCode's row.
 */
export function toolView(openrho: boolean, tool: string) {
  if (!openrho || OWN.has(tool) || tool === "execute") return "opencode" as const

  return "card" as const
}

/** The amber out-of-credit card only for the RHOBEAR balance error, only in OpenRho's frame. */
export const creditCard = (openrho: boolean, message: string) => openrho && outOfCredit(message)

/** Picking the machine the chat is on just closes the menu; another opens OpenCode's location picker. */
export const machinePick = (current: boolean) => (current ? ("close" as const) : ("move" as const))

/** The app's own server, unnamed and on loopback, reads "This computer". */
export const thisComputer = (conn: { displayName?: string }, url: string | undefined) =>
  !conn.displayName && !!url && !!loopbackOrigin(url)
