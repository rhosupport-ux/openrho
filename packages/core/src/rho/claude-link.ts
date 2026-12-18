import type { Fetch } from "./device"
import { cloudBase } from "./device"

/**
 * Connect your Claude account (Anthropic linked billing): the customer's Claude organization approves OpenRho on
 * Anthropic's page and pays for Claude here. The cloud holds the link; rho never sees a Claude token.
 */
export type ClaudeLinkStatus = {
  available: boolean
  status: "connected" | "disconnected" | "not_connected"
  models: { id: string; name: string }[]
  spendNote: string
}

const displayable = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 256 && !/[\x00-\x1f\x7f-\x9f]/.test(value)

async function call(cloud: string, session: string, method: "GET" | "POST" | "DELETE", send: Fetch): Promise<unknown> {
  const response = await send(`${cloudBase(cloud)}/v1/account/claude-link`, {
    method,
    headers: { authorization: `Bearer ${session}` },
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  })
  const body: unknown = await response.json().catch(() => undefined)
  if (!response.ok) {
    const message = body && typeof body === "object" ? (body as { message?: unknown }).message : undefined
    throw new Error(displayable(message) ? message : `The Claude link request failed (HTTP ${response.status})`)
  }
  return body
}

export async function claudeLinkStatus(cloud: string, session: string, send: Fetch = fetch): Promise<ClaudeLinkStatus> {
  const body = await call(cloud, session, "GET", send)
  if (!body || typeof body !== "object") throw new Error("Invalid Claude link response")
  const value = body as Record<string, unknown>
  const status = value.status === "connected" || value.status === "disconnected" ? value.status : "not_connected"
  const models = (Array.isArray(value.models) ? value.models : []).flatMap((raw) => {
    const item = raw && typeof raw === "object" ? raw as { id?: unknown; label?: unknown } : {}
    return displayable(item.id) && /^claude-/.test(item.id) ? [{ id: item.id, name: displayable(item.label) ? item.label : item.id }] : []
  })
  return { available: value.available === true, status, models, spendNote: displayable(value.spendNote) ? value.spendNote : "" }
}

/** Anthropic's approval page for this account. Only an https address is ever opened. */
export async function startClaudeLink(cloud: string, session: string, send: Fetch = fetch): Promise<string> {
  const body = await call(cloud, session, "POST", send)
  const url = body && typeof body === "object" ? (body as { authorizeUrl?: unknown }).authorizeUrl : undefined
  if (typeof url !== "string" || new URL(url).protocol !== "https:") throw new Error("Invalid Claude link response")
  return url
}

export async function unlinkClaude(cloud: string, session: string, send: Fetch = fetch): Promise<void> {
  await call(cloud, session, "DELETE", send)
}

/** Waits (bounded) until the cloud sees the link Anthropic just approved. */
export async function awaitClaudeLink(
  cloud: string,
  session: string,
  options: { send?: Fetch; now?: () => number; sleep?: (ms: number) => Promise<void>; signal?: AbortSignal; until: number },
): Promise<ClaudeLinkStatus> {
  const now = options.now ?? Date.now
  const sleep = options.sleep ?? ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)))
  while (now() < options.until) {
    options.signal?.throwIfAborted()
    const status = await claudeLinkStatus(cloud, session, options.send)
    if (status.status === "connected") return status
    await sleep(2_000)
  }
  throw new Error("The Claude link was not approved in time")
}
