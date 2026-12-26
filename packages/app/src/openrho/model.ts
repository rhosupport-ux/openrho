import type { TimelineDetail } from "@openrho/session-ui/timeline/detail"
import { loopbackOrigin } from "@/runtime/server/loopback"

/**
 * What OpenRho's screens say about a chat and its tool calls (the Builds app v2 desktop mockups, renamed OpenRho).
 * Pure: the components feed it OpenRho's own session, permission and message data.
 */

/** Where Servers are bought until the in-app Servers screen lands. */
export const SERVERS_URL = "https://api.rhobear.ai/buy/servers"

/** Where an order's steps stand and a server is started again: the account page, not the shop. */
export const ACCOUNT_URL = "https://api.rhobear.ai/account"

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

export type ChatState = "working" | "lost" | "needs-you" | "new" | "idle" | "ended" | "unavailable"

/** The i18n key of each state a chat or a step shows. */
export const STATE_KEY: Record<ChatState | "done" | "running" | "failed", string> = {
  working: "openrho.state.working",
  lost: "openrho.state.lost",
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

/** OpenRho's inbox status of a chat, in the mockup's words. */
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

/** How OpenRho's thread shows a turn: steps and thoughts in a row are one group, which `steps.tsx` draws. */
export const OPENRHO_TIMELINE: TimelineDetail = {
  shell: { placement: "grouped", details: "collapsed" },
  edit: { placement: "grouped", details: "collapsed" },
  thinking: { placement: "grouped", details: "collapsed" },
  subagents: { placement: "separate" },
  notices: { placement: "grouped" },
  tools: { placement: "grouped" },
  commentary: { placement: "separate" },
}

/** Where plans are bought. */
export const PLANS_URL = "https://api.rhobear.ai/buy"

/** Whether a turn failed because the account ran out of credit (core's wording of the gateway's 402). */
export function outOfCredit(message: string) {
  return message.includes("Your RHOBEAR balance has run out")
}

/** The amber out-of-credit card only for the RHOBEAR balance error, only in OpenRho's frame. */
export const creditCard = (openrho: boolean, message: string) => openrho && outOfCredit(message)

/** Picking the machine the chat is on just closes the menu; another opens OpenRho's location picker. */
export const machinePick = (current: boolean) => (current ? ("close" as const) : ("move" as const))

/** The app's own server, unnamed and on loopback, reads "This computer". */
export const thisComputer = (conn: { displayName?: string }, url: string | undefined) =>
  !conn.displayName && !!url && !!loopbackOrigin(url)
