import { createHash } from "node:crypto"
import type { Fetch } from "./device"
import { cloudBase } from "./device"

/**
 * Which RHOBEAR account a session is, as an opaque id: its cloud and email, which stay the same across sign-ins,
 * hashed so that no answer carries either. Never the session token.
 */
export function accountIdOf(session: { url: string; email: string }): string {
  return createHash("sha256")
    .update(`${cloudBase(session.url)}\n${session.email.trim().toLowerCase()}`)
    .digest("hex")
    .slice(0, 32)
}

/** The cloud answered and said no; any other failure leaves open whether the request was carried out. */
export class CloudRefusal extends Error {
  constructor(
    readonly status: number,
    readonly code?: string,
  ) {
    super(`The cloud request failed (HTTP ${status})`)
  }
}

export async function request(
  cloud: string,
  session: string,
  path: string,
  send: Fetch,
  body?: unknown,
): Promise<unknown> {
  const response = await send(`${cloudBase(cloud)}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: {
      authorization: `Bearer ${session}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) {
    const answer: unknown = await response.json().catch(() => undefined)
    const code = answer && typeof answer === "object" && "error" in answer ? String(answer.error) : undefined
    throw new CloudRefusal(response.status, code)
  }
  return response.json()
}

/**
 * Mint once: the server returns the secret only in this response. Never retry this POST after an answer that may have
 * made a key. The key is marked as OpenRho's own, the only kind of RHOBEAR key that reaches a linked Claude account.
 * The cloud gives that mark only to a browser sign-in: a phone-approved one is refused it, with no key made, and takes
 * a plain key.
 */
export async function createInferenceKey(cloud: string, session: string, label: string, send: Fetch = fetch) {
  const mint = (body: unknown) => request(cloud, session, "/v1/inference/keys", send, body)
  let openrho = true
  const result = await mint({ label, client: "openrho" }).catch((error: unknown) => {
    if (!(error instanceof CloudRefusal && error.code === "openrho_key_from_rho_only")) throw error
    openrho = false
    return mint({ label })
  })
  if (!result || typeof result !== "object") throw new Error("Invalid inference key response")
  const { id, token, baseUrl } = result as Record<string, unknown>
  if (typeof id !== "string" || !id || typeof token !== "string" || !token || typeof baseUrl !== "string") {
    throw new Error("Invalid inference key response")
  }
  cloudBase(baseUrl)
  return { id, token, baseUrl, openrho }
}

/** Today's free voice of an AI plan: `seconds` left of the hour, until `resetsAt`. */
export type FreeVoice = { seconds: number; resetsAt: string }

function freeVoice(value: unknown): FreeVoice | undefined {
  if (!value || typeof value !== "object") return
  const { subscribed, unavailable, seconds, resetsAt } = value as Record<string, unknown>
  if (subscribed !== true || unavailable === true || typeof resetsAt !== "string") return
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0 ? { seconds, resetsAt } : undefined
}

export async function inferenceCredit(cloud: string, session: string, send: Fetch = fetch): Promise<number> {
  return (await accountCredit(cloud, session, send)).balanceUsd
}

/** The credit, and the free voice of today when a plan brings some. */
export async function accountCredit(
  cloud: string,
  session: string,
  send: Fetch = fetch,
): Promise<{ balanceUsd: number; voice?: FreeVoice }> {
  const result = await request(cloud, session, "/v1/inference/credit", send)
  if (!result || typeof result !== "object" || typeof (result as Record<string, unknown>).balanceUsd !== "number") {
    throw new Error("Invalid credit response")
  }
  const amount = (result as { balanceUsd: number }).balanceUsd
  if (!Number.isFinite(amount) || amount < 0) throw new Error("Invalid credit response")
  const voice = freeVoice((result as { voice?: unknown }).voice)
  return { balanceUsd: amount, ...(voice && { voice }) }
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

export type CatalogEntry = { name?: string; context?: number; price?: { input: number; output: number } }

/** Each model's display name, how much it reads and its retail price per 1M tokens in the account's API catalog (GET /v1/inference/models). */
export async function inferenceCatalog(
  cloud: string,
  session: string,
  send: Fetch = fetch,
): Promise<Map<string, CatalogEntry>> {
  const result = await request(cloud, session, "/v1/inference/models", send)
  const models = result && typeof result === "object" ? (result as { models?: unknown }).models : undefined
  if (!Array.isArray(models)) throw new Error("Invalid model list response")
  const catalog = new Map<string, CatalogEntry>()
  for (const raw of models) {
    const item =
      raw && typeof raw === "object"
        ? (raw as { id?: unknown; name?: unknown; inputPerM?: unknown; outputPerM?: unknown; context?: unknown })
        : {}
    if (!shown(item.id)) continue
    catalog.set(item.id, {
      ...(shown(item.name) ? { name: item.name } : {}),
      ...(count(item.context) && item.context > 0 ? { context: item.context } : {}),
      ...(price(item.inputPerM) && price(item.outputPerM)
        ? { price: { input: item.inputPerM, output: item.outputPerM } }
        : {}),
    })
  }
  return catalog
}

const price = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0
export const shown = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 256 && !/[\x00-\x1f\x7f-\x9f]/.test(value)
const count = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {}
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
  cloud: string,
  session: string,
  send: Fetch = fetch,
): Promise<{ keys: InferenceKey[]; complete: boolean }> {
  const rows = list(await request(cloud, session, "/v1/inference/keys", send), "keys")
  const keys = rows.flatMap((item) =>
    shown(item.id)
      ? [
          {
            id: item.id,
            label: plain(item.label),
            createdAt: shown(item.createdAt) ? item.createdAt : "",
            ...(shown(item.lastUsedAt) ? { lastUsedAt: item.lastUsedAt } : {}),
          },
        ]
      : [],
  )
  return { keys, complete: keys.length === rows.length }
}

/** A name as it can be shown: control characters become spaces, runs of space one, at most 256 characters. */
const plain = (value: unknown) =>
  typeof value === "string"
    ? value
        .replace(/[\x00-\x1f\x7f-\x9f]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 256)
    : ""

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
      ? {
          pack: {
            label: pack.label,
            calls: pack.calls,
            used: pack.used,
            left: pack.left,
            renews: pack.renews === true,
          },
        }
      : {}),
    ...(shown(end) ? { periodEnd: end } : {}),
    tools: list(result, "tools").flatMap((item) =>
      shown(item.tool) && bucket(item.bucket) && count(item.calls)
        ? [{ tool: item.tool, bucket: item.bucket, calls: item.calls }]
        : [],
    ),
  }
}

export type AccountServer = {
  id: string
  tier: string
  status: string
  createdAt?: string
  /** What GET /v1/servers adds by id; each is left out when the cloud did not tell it. */
  name?: string
  sizeGb?: number
  place?: string
  address?: string
  monthlyUsd?: number
  nextBillAt?: string
  endsAt?: string
}

/**
 * The servers this account rents (GET /v1/spaces), apart from its API wallet and the ones already deleted. What
 * GET /v1/servers tells about each joins by id; when that read fails the spaces answer still stands.
 */
export async function accountServers(cloud: string, session: string, send: Fetch = fetch): Promise<AccountServer[]> {
  const spaces = list(await request(cloud, session, "/v1/spaces", send), "spaces")
  const details = await serverDetails(cloud, session, send)
  return spaces.flatMap((item) =>
    shown(item.spaceId) && shown(item.tier) && shown(item.status) && item.tier !== "api" && item.status !== "deleted"
      ? [
          {
            id: item.spaceId,
            tier: item.tier,
            status: item.status,
            ...(shown(item.createdAt) ? { createdAt: item.createdAt } : {}),
            ...details.get(item.spaceId),
          },
        ]
      : [],
  )
}

/** Why a computer is away, in the cloud's words: OpenRho was closed, reaching it was switched off, or no connection. */
const AWAY = ["closed", "switched_off", "lost"] as const

export type AccountComputer = {
  id: string
  name: string
  os?: string
  version?: string
  lastSeenAt?: string
  online: boolean
  away?: (typeof AWAY)[number]
}

/**
 * The account's computers (GET /v1/machines). A row without an id or a known online state is left out: it is not a
 * computer this desktop could show or reach. A name keeps only what can be shown, and a computer the cloud does not
 * name is still a computer. This computer itself is left out by the caller, which knows which one it is.
 */
export async function accountComputers(
  cloud: string,
  session: string,
  send: Fetch = fetch,
): Promise<AccountComputer[]> {
  return list(await request(cloud, session, "/v1/machines", send), "machines").flatMap((item) => {
    const away = AWAY.find((word) => word === item.away)

    return shown(item.id) && typeof item.online === "boolean"
      ? [
          {
            id: item.id,
            name: plain(item.name) || "Computer",
            ...(shown(item.os) ? { os: item.os } : {}),
            ...(shown(item.version) ? { version: item.version } : {}),
            ...(shown(item.lastSeenAt) ? { lastSeenAt: item.lastSeenAt } : {}),
            online: item.online,
            ...(away ? { away } : {}),
          },
        ]
      : []
  })
}

/** What GET /v1/servers says about each server, by id. A read that fails or can't be read tells nothing. */
async function serverDetails(cloud: string, session: string, send: Fetch) {
  const result = await request(cloud, session, "/v1/servers", send).catch(() => undefined)
  const rows = record(result).servers
  const details = new Map<string, Partial<AccountServer>>()
  if (!Array.isArray(rows)) return details
  for (const raw of rows) {
    const item = record(raw)
    if (!shown(item.id)) continue
    const address = shown(item.ipv4) ? item.ipv4 : shown(item.ipv6) ? item.ipv6 : undefined
    details.set(item.id, {
      // The servers answer names the state it is in now; the spaces answer stands when it says nothing.
      ...(shown(item.status) ? { status: item.status } : {}),
      ...(shown(item.name) ? { name: item.name } : {}),
      ...(count(item.size_gb) ? { sizeGb: item.size_gb } : {}),
      ...(shown(item.location) ? { place: item.location } : {}),
      ...(address ? { address } : {}),
      ...(price(item.monthly_usd) ? { monthlyUsd: item.monthly_usd } : {}),
      ...(shown(item.next_bill_at) ? { nextBillAt: item.next_bill_at } : {}),
      ...(shown(item.ends_at) ? { endsAt: item.ends_at } : {}),
    })
  }
  return details
}

/** One step of a server order, in the cloud's own words: done, the one now, or still to come. */
export type ServerStep = { id: string; label: string; state: "done" | "current" | "todo" }

/**
 * The account's latest server order (GET /v1/servers/order), and how far it got. The status is the cloud's own word:
 * one added later is kept as it is, so the app shows its note or nothing rather than a state it did not name. The
 * checkout address is never read, so it can never reach the app.
 */
export type AccountServerOrder = {
  status: string
  plan?: string
  step?: string
  steps: ServerStep[]
  note?: string
  serverId?: string
  updatedAt?: string
}

export async function accountServerOrder(
  cloud: string,
  session: string,
  send: Fetch = fetch,
): Promise<AccountServerOrder> {
  const result = record(await request(cloud, session, "/v1/servers/order", send))
  if (!shown(result.status)) throw new Error("Invalid server order response")
  const note = plain(result.note)
  return {
    status: result.status,
    ...(shown(result.plan) ? { plan: result.plan } : {}),
    ...(shown(result.step) ? { step: result.step } : {}),
    steps: serverSteps(result.steps),
    ...(note ? { note } : {}),
    ...(shown(result.server_id) ? { serverId: result.server_id } : {}),
    ...(shown(result.updated_at) ? { updatedAt: result.updated_at } : {}),
  }
}

function serverSteps(value: unknown): ServerStep[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((raw) => {
    const item = record(raw)
    return shown(item.id) &&
      shown(item.label) &&
      (item.state === "done" || item.state === "current" || item.state === "todo")
      ? [{ id: item.id, label: item.label, state: item.state }]
      : []
  })
}

/** End only the current device session. A false result means the cloud did not confirm cleanup. */
export async function endDeviceSession(cloud: string, session: string, send: Fetch = fetch): Promise<boolean> {
  try {
    const base = cloudBase(cloud)
    const call = (path: string, method: string) =>
      send(`${base}${path}`, {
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
export async function revokeInferenceKey(
  cloud: string,
  session: string,
  id: string,
  send: Fetch = fetch,
): Promise<boolean> {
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

/** The account's thumb on one of our models, or what they wrote about it (POST /v1/models/feedback). */
export type ModelFeedback = { model: string; thumb?: "up" | "down" | null; kind?: "feedback"; text?: string }

export async function sendModelFeedback(
  session: { url: string; token: string },
  feedback: ModelFeedback,
  send: Fetch = fetch,
) {
  await request(session.url, session.token, "/v1/models/feedback", send, feedback)
}
