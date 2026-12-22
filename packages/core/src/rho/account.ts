import type { Fetch } from "./device"
import { cloudBase } from "./device"

async function request(cloud: string, session: string, path: string, send: Fetch, body?: unknown): Promise<unknown> {
  const response = await send(`${cloudBase(cloud)}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { authorization: `Bearer ${session}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) throw new Error(`The cloud request failed (HTTP ${response.status})`)
  return response.json()
}

/**
 * Mint once: the server returns the secret only in this response. Never retry this POST automatically. The key is
 * marked as OpenRho's own, the only kind of RHOBEAR key that reaches a linked Claude account.
 */
export async function createInferenceKey(cloud: string, session: string, label: string, send: Fetch = fetch) {
  const result = await request(cloud, session, "/v1/inference/keys", send, { label, client: "openrho" })
  if (!result || typeof result !== "object") throw new Error("Invalid inference key response")
  const { id, token, baseUrl } = result as Record<string, unknown>
  if (typeof id !== "string" || !id || typeof token !== "string" || !token || typeof baseUrl !== "string") {
    throw new Error("Invalid inference key response")
  }
  cloudBase(baseUrl)
  return { id, token, baseUrl }
}

export async function inferenceCredit(cloud: string, session: string, send: Fetch = fetch): Promise<number> {
  const result = await request(cloud, session, "/v1/inference/credit", send)
  if (!result || typeof result !== "object" || typeof (result as Record<string, unknown>).balanceUsd !== "number") {
    throw new Error("Invalid credit response")
  }
  const amount = (result as { balanceUsd: number }).balanceUsd
  if (!Number.isFinite(amount) || amount < 0) throw new Error("Invalid credit response")
  return amount
}

/** What is left of the account's AI plan this month, or null without a plan (GET /v1/plans/status). */
export type PlanCredits = { left: number; walletAfterPlan: boolean }

export async function planCredits(cloud: string, session: string, send: Fetch = fetch): Promise<PlanCredits | null> {
  const result = await request(cloud, session, "/v1/plans/status", send)
  if (!result || typeof result !== "object" || !("credits" in result)) throw new Error("Invalid plan response")
  const { credits, walletAfterPlan } = result as { credits: unknown; walletAfterPlan?: unknown }
  if (credits === null) return null
  const left = typeof credits === "object" ? (credits as { left?: unknown }).left : undefined
  if (typeof left !== "number" || !Number.isFinite(left) || left < 0) throw new Error("Invalid plan response")
  return { left, walletAfterPlan: walletAfterPlan === true }
}

export type CatalogEntry = { name?: string; price?: { input: number; output: number } }

/** Each model's display name and retail price per 1M tokens in the account's API catalog (GET /v1/inference/models). */
export async function inferenceCatalog(cloud: string, session: string, send: Fetch = fetch): Promise<Map<string, CatalogEntry>> {
  const result = await request(cloud, session, "/v1/inference/models", send)
  const models = result && typeof result === "object" ? (result as { models?: unknown }).models : undefined
  if (!Array.isArray(models)) throw new Error("Invalid model list response")
  const catalog = new Map<string, CatalogEntry>()
  for (const raw of models) {
    const item = raw && typeof raw === "object" ? (raw as { id?: unknown; name?: unknown; inputPerM?: unknown; outputPerM?: unknown }) : {}
    if (!shown(item.id)) continue
    catalog.set(item.id, {
      ...(shown(item.name) ? { name: item.name } : {}),
      ...(price(item.inputPerM) && price(item.outputPerM) ? { price: { input: item.inputPerM, output: item.outputPerM } } : {}),
    })
  }
  return catalog
}

const price = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0
const shown = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 256 && !/[\x00-\x1f\x7f-\x9f]/.test(value)
const count = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0
const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" ? (value as Record<string, unknown>) : {})
function list(result: unknown, field: string) {
  const items = record(result)[field]
  if (!Array.isArray(items)) throw new Error(`Invalid ${field} response`)
  return items.map(record)
}

export type InferenceKey = { id: string; label: string; createdAt: string; lastUsedAt?: string }

/**
 * The account's API keys (GET /v1/inference/keys): ids and labels only; the cloud never returns a key again. Every key
 * with an id is kept, whatever its name or date, since a key left out would read as revoked: a name keeps only what
 * can be shown, and a date that can't be shown is empty. `complete` is false when a row had no id to keep.
 */
export async function inferenceKeys(
  cloud: string, session: string, send: Fetch = fetch,
): Promise<{ keys: InferenceKey[]; complete: boolean }> {
  const rows = list(await request(cloud, session, "/v1/inference/keys", send), "keys")
  const keys = rows.flatMap((item) =>
    shown(item.id)
      ? [{ id: item.id, label: plain(item.label), createdAt: shown(item.createdAt) ? item.createdAt : "", ...(shown(item.lastUsedAt) ? { lastUsedAt: item.lastUsedAt } : {}) }]
      : [],
  )
  return { keys, complete: keys.length === rows.length }
}

/** A name as it can be shown: control characters become spaces, runs of space one, at most 256 characters. */
const plain = (value: unknown) =>
  typeof value === "string" ? value.replace(/[\x00-\x1f\x7f-\x9f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 256) : ""

export type McpUsage = {
  pack?: { label: string; calls: number; used: number; left: number; renews: boolean }
  periodEnd?: string
  tools: { tool: string; bucket: "credits" | "pack"; calls: number }[]
}

// The cloud's buckets (cloud/src/plans/mcp-store.mjs bucketOf): a call uses credit or counts on the plan. Its own
// dev tools ("internal") and any bucket it adds later are left out rather than shown as either.
const bucket = (value: unknown): value is "credits" | "pack" => value === "credits" || value === "pack"

/** The account's MCP pack this period and each tool's calls (GET /v1/mcp/usage). No pack is reported as none. */
export async function mcpUsage(cloud: string, session: string, send: Fetch = fetch): Promise<McpUsage> {
  const result = await request(cloud, session, "/v1/mcp/usage", send)
  const pack = record(record(result).pack)
  const end = record(record(result).period).end
  return {
    ...(shown(pack.label) && count(pack.calls) && count(pack.used) && count(pack.left)
      ? { pack: { label: pack.label, calls: pack.calls, used: pack.used, left: pack.left, renews: pack.renews === true } }
      : {}),
    ...(shown(end) ? { periodEnd: end } : {}),
    tools: list(result, "tools").flatMap((item) =>
      shown(item.tool) && bucket(item.bucket) && count(item.calls) ? [{ tool: item.tool, bucket: item.bucket, calls: item.calls }] : [],
    ),
  }
}

export type AccountServer = { id: string; tier: string; status: string; createdAt?: string }

/** The servers this account rents (GET /v1/spaces), apart from its API wallet and the ones already deleted. */
export async function accountServers(cloud: string, session: string, send: Fetch = fetch): Promise<AccountServer[]> {
  return list(await request(cloud, session, "/v1/spaces", send), "spaces").flatMap((item) =>
    shown(item.spaceId) && shown(item.tier) && shown(item.status) && item.tier !== "api" && item.status !== "deleted"
      ? [{ id: item.spaceId, tier: item.tier, status: item.status, ...(shown(item.createdAt) ? { createdAt: item.createdAt } : {}) }]
      : [],
  )
}

/** End only the current device session. A false result means the cloud did not confirm cleanup. */
export async function endDeviceSession(cloud: string, session: string, send: Fetch = fetch): Promise<boolean> {
  try {
    const base = cloudBase(cloud)
    const call = (path: string, method: string) => send(`${base}${path}`, {
      method,
      headers: { authorization: `Bearer ${session}` },
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    })
    const list = await call("/v1/auth/devices", "GET")
    if (list.status === 401) return true
    if (!list.ok) return false
    const body: unknown = await list.json()
    if (!body || typeof body !== "object") return false
    const devices = (body as Record<string, unknown>).devices
    if (!Array.isArray(devices)) return false
    const current = devices.find((device) => device && typeof device === "object" && device.current === true)
    if (!current || typeof current.id !== "string" || !current.id) return false
    const removed = await call(`/v1/auth/devices/${encodeURIComponent(current.id)}`, "DELETE")
    return removed.status === 200 || removed.status === 401
  } catch {
    return false
  }
}

/** A 404 confirms the account no longer has this key; other errors leave cleanup pending. */
export async function revokeInferenceKey(cloud: string, session: string, id: string, send: Fetch = fetch): Promise<boolean> {
  try {
    if (!id) return false
    const response = await send(`${cloudBase(cloud)}/v1/inference/keys/${encodeURIComponent(id)}`, {
      method: "DELETE",
      headers: { authorization: `Bearer ${session}` },
      redirect: "error",
      signal: AbortSignal.timeout(15_000),
    })
    return response.ok || response.status === 404
  } catch {
    return false
  }
}
