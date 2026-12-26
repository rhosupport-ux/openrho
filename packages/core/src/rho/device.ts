/** The cloud's phone-approval request. The poll handle is a secret and must never be shown. */
export type Fetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

export interface DeviceSignIn {
  code: string
  poll: string
  expiresAt: string
}

export function cloudBase(cloud: string): string {
  const base = new URL(cloud)
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname)
  if ((base.protocol !== "https:" && !(local && base.protocol === "http:")) || base.username || base.password || base.search || base.hash) {
    throw new Error("Invalid cloud address")
  }
  return base.href.replace(/\/+$/, "")
}

/** Start an approval using the existing RHOBEAR device-sign-in protocol. */
export async function startDeviceSignIn(
  cloud: string,
  ask: { email: string; label: string; client: string },
  send: Fetch = fetch,
): Promise<DeviceSignIn> {
  const response = await send(`${cloudBase(cloud)}/v1/auth/device/start`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(ask),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) throw new Error(`The cloud did not start sign-in (HTTP ${response.status})`)
  const value: unknown = await response.json()
  if (!value || typeof value !== "object") throw new Error("Invalid sign-in response")
  const { code, poll, expiresAt } = value as Record<string, unknown>
  if (
    typeof code !== "string" || !/^[A-Za-z0-9]{3,10}(-[A-Za-z0-9]{3,10}){0,2}$/.test(code) ||
    typeof poll !== "string" || !/^[A-Za-z0-9_-]{16,200}$/.test(poll) ||
    typeof expiresAt !== "string" || !Number.isFinite(Date.parse(expiresAt))
  ) throw new Error("Invalid sign-in response")
  return { code, poll, expiresAt }
}

export type DeviceAnswer = { status: "approved"; token: string } | { status: "pending" | "denied" | "expired" | "collected" }

class CloudStatusError extends Error {
  constructor(readonly status: number) {
    super(`The cloud refused the sign-in check (HTTP ${status})`)
  }
}

/** One poll. Callers control the bounded wait and keep the returned token out of terminal output. */
export async function pollDeviceSignIn(cloud: string, poll: string, send: Fetch = fetch): Promise<DeviceAnswer> {
  const response = await send(`${cloudBase(cloud)}/v1/auth/device/poll`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ poll }),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok) throw new CloudStatusError(response.status)
  const value: unknown = await response.json()
  if (!value || typeof value !== "object") throw new Error("Invalid sign-in response")
  const { status, token } = value as Record<string, unknown>
  if (status === "approved" && typeof token === "string" && token.length > 0) return { status, token }
  if (status === "pending" || status === "denied" || status === "expired" || status === "collected") return { status }
  throw new Error("Invalid sign-in response")
}

/** Wait for the phone decision, with a five-minute ceiling and backoff for a busy cloud. */
export async function awaitDeviceApproval(
  cloud: string,
  started: DeviceSignIn,
  options: { now?: () => number; sleep?: (ms: number) => Promise<void>; fetch?: Fetch; signal?: AbortSignal } = {},
): Promise<Exclude<DeviceAnswer, { status: "pending" }>> {
  cloudBase(cloud)
  const now = options.now ?? Date.now
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  const deadline = now() + Math.min(300_000, Math.max(0, Date.parse(started.expiresAt) - now()))
  let wait = 3000
  while (now() < deadline) {
    options.signal?.throwIfAborted()
    await sleep(Math.min(wait, Math.max(0, deadline - now())))
    options.signal?.throwIfAborted()
    if (now() >= deadline) break
    wait = 3000
    let answer: DeviceAnswer
    try {
      answer = await pollDeviceSignIn(cloud, started.poll, options.fetch)
    } catch (error) {
      if (error instanceof CloudStatusError && error.status === 429) { wait = 10_000; continue }
      if (error instanceof CloudStatusError && error.status >= 500) continue
      if (error instanceof TypeError || (error instanceof Error && error.name === "TimeoutError")) continue
      throw error
    }
    if (answer.status !== "pending") return answer
    options.signal?.throwIfAborted()
  }
  return { status: "expired" }
}

export type BrowserMethod = "apple" | "google" | "github" | "email"
export interface BrowserSignIn { handoff: string; secret: string; url?: string }

/** The cloud's own sentence for the mail limit, which names the real wait. Only one short, plain line is shown. */
async function limitWords(response: Response): Promise<string | undefined> {
  const answer: unknown = await response.json().catch(() => undefined)
  if (!answer || typeof answer !== "object" || !("error" in answer) || answer.error !== "too_many_sign_in_emails") return undefined
  if (!("message" in answer) || typeof answer.message !== "string") return undefined
  return /^[\x20-\x7e]{1,200}$/.test(answer.message) ? answer.message : undefined
}

async function postJson(cloud: string, path: string, body: unknown, send: Fetch, failure: string): Promise<Record<string, unknown>> {
  const response = await send(`${cloudBase(cloud)}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  })
  // The person reads this one: asking for several sign-in mails in a row is a thing people do.
  if (response.status === 429) throw new Error((await limitWords(response)) ?? "Too many sign-ins in a row. Use another way to sign in, or try again later.")
  if (!response.ok) throw new Error(`${failure} (HTTP ${response.status})`)
  const value: unknown = await response.json()
  if (!value || typeof value !== "object") throw new Error("Invalid sign-in response")
  return value as Record<string, unknown>
}

/** Start a browser sign-in that comes back to this computer's loopback port. The secret must never be shown. */
export async function startBrowserSignIn(
  cloud: string,
  ask: { method: BrowserMethod; port: number; label: string; email?: string; waits?: number },
  send: Fetch = fetch,
): Promise<BrowserSignIn> {
  const { handoff, secret, url } = await postJson(cloud, "/v1/auth/rhobear/start", { ...ask, returnTo: "rho" }, send, "The cloud did not start sign-in")
  if (typeof handoff !== "string" || !handoff || typeof secret !== "string" || !secret) throw new Error("Invalid sign-in response")
  if (ask.method === "email") return { handoff, secret }
  if (typeof url !== "string") throw new Error("Invalid sign-in response")
  const page = new URL(url)
  if (page.protocol !== "https:" || page.username || page.password) throw new Error("Invalid sign-in response")
  return { handoff, secret, url }
}

/** Tell the cloud nobody waits for this sign-in any more, so a link opened later gets a page that says so. */
export async function cancelBrowserSignIn(cloud: string, proof: { handoff: string; secret: string }, send: Fetch = fetch): Promise<void> {
  await postJson(cloud, "/v1/auth/rhobear/cancel", proof, send, "The cloud did not end the sign-in")
}

/** Trade the browser's one-use code and this attempt's secret for the account session. */
export async function finishBrowserSignIn(
  cloud: string,
  proof: { handoff: string; code: string; secret: string },
  send: Fetch = fetch,
): Promise<{ token: string; email?: string }> {
  const { accessToken, email } = await postJson(cloud, "/v1/auth/rhobear/finish", proof, send, "The cloud did not finish sign-in")
  if (typeof accessToken !== "string" || !accessToken) throw new Error("Invalid sign-in response")
  return { token: accessToken, ...(typeof email === "string" && email ? { email } : {}) }
}
