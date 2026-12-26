import type { ServerHealth } from "@/runtime/server/health-machine"
import type { InboxStatus } from "@/shell/titlebar/inbox-model"

export type Panel =
  | "agents"
  | "tools"
  | "rooms"
  | "skills"
  | "memory"
  | "automations"
  | "running"
  | "questions"
  | "pulls"
  | "for-you"
  | "machines"
  | "keys"
  | "credit"
  | MarketPanel

/** What RHOBEAR and others offer, under one name in the side bar; open to look at with nobody signed in. */
export const MARKET_PANELS = [
  "front",
  "apps",
  "pictures",
  "make3d",
  "talk",
  "search",
  "files",
  "business",
  "models",
  "servers",
  "always-on",
  "connectors",
  "plans",
  "addons",
] as const

export type MarketPanel = (typeof MARKET_PANELS)[number]

/** The side bar's place a panel belongs to. */
export const panelPlace = (panel: Panel) => (MARKET_PANELS.some((item) => item === panel) ? "marketplace" : panel)

export type Status = {
  key: `openrho.status.${string}`
  params?: Record<string, number>
  tone: "green" | "amber" | "red" | "blue" | "neutral"
}

/** The cloud's cap on an account's API keys (MAX_API_KEYS); it refuses an eleventh. */
export const KEY_LIMIT = 10

/** RHOBEAR's own MCP plans and its servers, as the account web pages sell them. */
export const MCP_PLANS_URL = "https://api.rhobear.ai/buy/mcp"

export function money(amount: number, digits = 2, currency = "USD") {
  if (!Number.isFinite(amount) || amount < 0) return undefined
  // Three letters is all the formatter takes; it throws at anything else.

  if (!/^[A-Z]{3}$/i.test(currency)) return `${amount.toFixed(2)} ${currency}`

  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: digits,
  }).format(amount)
}

export function machineStatus(health: ServerHealth | undefined): Status {
  switch (health?.type) {
    case "healthy":
      return { key: "openrho.status.connected", tone: "green" }
    case "checking":
    case "starting":
    case undefined:
      return { key: "openrho.status.checking", tone: "amber" }
    case "auth":
    case "unauthorized":
      return { key: "openrho.status.signIn", tone: "amber" }
    case "incompatible":
      return { key: "openrho.status.incompatible", tone: "red" }
    default:
      return { key: "openrho.status.offline", tone: "neutral" }
  }
}

export function agentStatus(health: ServerHealth | undefined, chats: InboxStatus[]): Status {
  const machine = machineStatus(health)

  if (machine.key !== "openrho.status.connected") return machine

  if (chats.some((s) => s === "approval" || s === "input")) return { key: "openrho.status.needsYou", tone: "blue" }
  const working = chats.filter((s) => s === "working").length

  return working
    ? { key: "openrho.status.working", params: { count: working }, tone: "green" }
    : { key: "openrho.status.idle", tone: "neutral" }
}

export function usagePercent(used: number, limit: number) {
  if (!Number.isFinite(used) || !Number.isFinite(limit) || limit <= 0) return 0

  return Math.min(100, Math.max(0, (used / limit) * 100))
}

export function mcpStatus(status: string): Status {
  if (status === "connected") return { key: "openrho.status.connected", tone: "green" }

  if (status === "disabled") return { key: "openrho.status.notConnected", tone: "neutral" }

  if (status === "failed") return { key: "openrho.status.failed", tone: "red" }

  if (status === "needs_auth" || status === "needs_client_registration")
    return { key: "openrho.status.signIn", tone: "amber" }

  return { key: "openrho.status.checking", tone: "amber" }
}

/** A rented server's state from the cloud; anything it does not name as running is not shown as on. */
export function serverStatus(status: string): Status {
  if (status === "ready" || status === "active") return { key: "openrho.status.on", tone: "green" }

  if (status === "provisioning") return { key: "openrho.status.settingUp", tone: "amber" }

  if (status === "failed") return { key: "openrho.status.failed", tone: "red" }

  return { key: "openrho.status.off", tone: "neutral" }
}

export type McpProduct = { product: string; tools: number; calls: number; bucket: string }

/**
 * The account's MCP calls this period by product (the tool name's first part) and by what paid for them, busiest first
 * (builds-4-3). A product used both on the plan and from credit is two rows, so neither way hides the other.
 */
export function mcpProducts(tools: readonly { tool: string; bucket: string; calls: number }[]): McpProduct[] {
  const products = new Map<string, McpProduct>()

  for (const item of tools) {
    const product = item.tool.split(/[._]/)[0]
    const key = `${product}\n${item.bucket}`
    const row = products.get(key) ?? { product, tools: 0, calls: 0, bucket: item.bucket }
    products.set(key, { ...row, tools: row.tools + 1, calls: row.calls + item.calls })
  }

  return [...products.values()].sort((a, b) => b.calls - a.calls)
}

export const mcpBucket = (bucket: string) => (bucket === "credits" ? "openrho.mcp.credit" : "openrho.mcp.pack")

const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["minute", 60],
  ["hour", 24],
  ["day", 30],
  ["month", 12],
  ["year", Infinity],
]

export function ago(at: number, now: number, locale: string) {
  let value = Math.round((at - now) / 60_000)

  for (const [unit, size] of STEPS) {
    if (Math.abs(value) < size) return new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(value, unit)
    value = Math.round(value / size)
  }

  return ""
}

/** A cloud timestamp as "Dec 10" (with the time when asked); undefined when the cloud sent no parseable date. */
export function shortDate(at: string | undefined, locale: string, time = false) {
  const value = at ? Date.parse(at) : NaN

  if (!Number.isFinite(value)) return undefined

  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    // Intl leaves out an option that is undefined.
    hour: time ? "numeric" : undefined,
    minute: time ? "2-digit" : undefined,
  }).format(value)
}

/** "Made Dec 8 · Used 2 min. ago", or "never used": the key's row under its name (builds-3-1). */
/**
 * What a key is called. Signing in on a computer makes one named `rho-<uuid>`, which tells nobody anything; when it was
 * made and used, beside it, tells them apart.
 */
export function keyName(label: string) {
  if (!label) return { key: "openrho.keys.untitled" as const }

  return /^rho-[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(label)
    ? { key: "openrho.keys.signIn" as const }
    : { text: label }
}

export function keyDetail(
  key: { createdAt: string; lastUsedAt?: string },
  now: number,
  locale: string,
): { key: "openrho.keys.used" | "openrho.keys.never"; params: Record<string, string> } {
  const made = shortDate(key.createdAt, locale) ?? "—"
  const used = key.lastUsedAt ? Date.parse(key.lastUsedAt) : NaN

  return Number.isFinite(used)
    ? { key: "openrho.keys.used", params: { made, used: ago(used, now, locale) } }
    : { key: "openrho.keys.never", params: { made } }
}

/** This computer as the phone sees it (GET /api/experimental/rhobear/remote). */
export type Remote = {
  enabled: boolean
  removed: boolean
  /** Nobody answered yet: put the question, or say once that it is already on. */
  ask?: "first" | "tell"
  machine: { id: string; name: string } | null
  online: boolean | null
}

/** What Pair a Phone shows first. `undefined` is still being read, null is signed out, "failed" could not be read. */
export type PhoneWay = "loading" | "signed-out" | "ask" | "connecting" | "ready" | "failed"

export function phoneWay(remote: Remote | null | undefined, failed: boolean): PhoneWay {
  if (remote === null) return "signed-out"

  if (remote === undefined) return failed ? "failed" : "loading"

  if (!remote.enabled) return "ask"

  return remote.machine && remote.online ? "ready" : "connecting"
}

export function remoteStatus(remote: Remote): Status {
  if (remote.removed) return { key: "openrho.status.removed", tone: "amber" }

  if (!remote.enabled) return { key: "openrho.status.off", tone: "neutral" }

  if (!remote.machine || remote.online === null) return { key: "openrho.status.checking", tone: "amber" }

  return remote.online
    ? { key: "openrho.status.reachable", tone: "green" }
    : { key: "openrho.status.offline", tone: "neutral" }
}

/** A first request to paste in a terminal. The key is named, never written in: it stays out of the shell's history. */
export const firstCall = (baseUrl: string, model = "MODEL_ID") =>
  [
    `curl ${baseUrl}/chat/completions \\`,
    `  -H "Authorization: Bearer $RHOBEAR_API_KEY" \\`,
    `  -H "Content-Type: application/json" \\`,
    `  -d '{"model": "${model}",`,
    `       "messages": [{"role": "user", "content": "Hi"}]}'`,
  ].join("\n")
