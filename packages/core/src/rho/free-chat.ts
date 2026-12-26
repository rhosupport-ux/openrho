export * as FreeChat from "./free-chat"

/**
 * Free chat: a signed-in person with a checked card gets an amount of chat every month. The proxy counts and refuses;
 * here it is read, shown and asked for. Amounts, dates and models always come from the proxy, never from this file.
 */
import { CloudRefusal } from "./account"
import { stripe } from "./buy"
import { cloudBase, type Fetch } from "./device"

export interface State {
  /** Whether the card was checked. Checking one charges nothing. */
  readonly card: "none" | "ok"
  /** The month's amount and what is used of it, in tokens. */
  readonly limit: number
  readonly used: number
  readonly resetsAt: string
  readonly models: readonly string[]
  /** Who pays the next message on one of these models, and on any other. The proxy says so; null is nobody. */
  readonly pays: Payer | null
  readonly paysOther: Payer | null
}

export type Payer = "free" | "plan" | "credit"

export type Refusal = "card" | "used-up" | "too-long" | "slow" | "no-pictures"

/** `free` may only be paid from the free amount, or is refused; with `auto` the proxy decides who pays. */
export const HEADER = "x-rho-chat"

type Key = { readonly baseUrl: string; readonly token: string }

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {}

const payer = (value: unknown): value is Payer | null =>
  value === null || value === "free" || value === "plan" || value === "credit"

const amount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0

const ask = (key: Key, path: string, method: "GET" | "POST", send: Fetch, more?: Record<string, string>) =>
  send(`${cloudBase(key.baseUrl)}/chat/free${path}`, {
    method,
    headers: { authorization: `Bearer ${key.token}`, ...more },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  })

/** Where the account stands, or null while free chat is switched off. An answer that makes no sense is an error, never a zero. */
export async function read(key: Key, send: Fetch = fetch): Promise<State | null> {
  const response = await ask(key, "", "GET", send)
  if (response.status === 404) return null
  if (!response.ok) throw new CloudRefusal(response.status)
  const { card, limit_tokens, used_tokens, resets_at, models, pays, pays_other } = record(
    await response.json(),
  )
  if (
    (card !== "none" && card !== "ok") ||
    !amount(limit_tokens) ||
    limit_tokens === 0 ||
    !amount(used_tokens) ||
    typeof resets_at !== "string" ||
    !Number.isFinite(Date.parse(resets_at)) ||
    !Array.isArray(models) ||
    models.length === 0 ||
    !models.every((model) => typeof model === "string") ||
    !payer(pays) ||
    !payer(pays_other)
  )
    throw new Error("Invalid free chat response")

  return {
    card,
    limit: limit_tokens,
    used: Math.min(used_tokens, limit_tokens),
    resetsAt: resets_at,
    models,
    pays,
    paysOther: pays_other,
  }
}

/** Said when the server names the reason without words of its own. */
export const PLACE_USED = "This computer already has its free chat on another account."

/**
 * Where the card is checked, on Stripe's own page. Without an address the card was checked already. The free amount
 * belongs to one card and one computer, so the check names the computer by its random id. `said` is why no card helps:
 * this computer has its free chat on another account.
 */
export async function card(key: Key, computer: string, send: Fetch = fetch): Promise<{ url?: string; said?: string }> {
  const response = await ask(key, "/card", "POST", send, { "x-rhobear-device": computer })
  const body: unknown = await response.json().catch(() => undefined)
  if (response.ok) return stripe(body)
  const code = codeOf(body)
  // The card was checked before, or a plan stands for one.
  if (response.status === 409 && (code === "card_already_ok" || code === "plan")) return {}
  if (response.status === 409) {
    const { message } = record(body)
    const words = typeof message === "string" ? message.trim() : ""
    // Any other no is said in the server's own words: the page did not fail, the server had a reason.
    if (words || code === "place_used") return { said: words || PLACE_USED }
  }
  throw new CloudRefusal(response.status, code)
}

/** The proxy says `{"error":"..."}`; other routes of ours `{"error":{"code":"..."}}`. */
function codeOf(body: unknown) {
  const { error } = record(body)
  const code = typeof error === "string" ? error : record(error).code

  return typeof code === "string" ? code : undefined
}

const REFUSALS: Record<string, Refusal> = {
  free_chat_card_needed: "card",
  free_chat_used_up: "used-up",
  free_context_too_long: "too-long",
  slow_down: "slow",
  free_chat_model: "no-pictures",
}

/** Why the proxy did not take a free request; undefined for every other answer. */
export function refusal(status: number, body: unknown): Refusal | undefined {
  if (![400, 402, 409, 429].includes(status)) return undefined
  const code = codeOf(body)

  return code !== undefined && Object.hasOwn(REFUSALS, code) ? REFUSALS[code] : undefined
}

/** What the chat shows. */
export const SAID: Record<Refusal | "used-up-credit" | "used-up-plan", string> = {
  card: "Free chat starts once your card is checked. Nothing is charged.",
  "used-up": "That was this month's free chat.",
  "used-up-credit": "That was this month's free chat. From here on your credit pays.",
  "used-up-plan": "That was this month's free chat. From here on your plan pays.",
  "too-long": "This chat is full. Start a new one for what comes next.",
  slow: "That was very fast. Wait a few seconds, then send it again.",
  "no-pictures": "This free model cannot look at pictures. Pick one that can under the message box.",
}

/** Begins the code of our own refusals, so that nobody takes them for an account without credit. */
export const CODE = "rho_free_"

/** Whether an answer of the provider is one of our own refusals. */
export const refusedFree = (body: string | undefined) => body?.includes(`"${CODE}`) === true

/** Whether an answer told the person that their credit or plan pays from here on. */
export const saidWhoPays = (body: string | undefined) =>
  body?.includes(`"${CODE}used-up-credit"`) === true || body?.includes(`"${CODE}used-up-plan"`) === true

/** The model a new chat starts with: the first free one that is there, thinking briefly where it can. */
export function starts(
  state: State | null | undefined,
  models: ReadonlyArray<{ readonly id: string; readonly efforts?: readonly string[] }>,
) {
  const model = state?.models.flatMap((id) => models.find((item) => item.id === id) ?? [])[0]
  if (!model) return undefined

  return { id: model.id, ...(model.efforts?.includes("low") && { variant: "low" }) }
}

/**
 * How a chat's request asks to be paid. The change from free to credit or a plan is said in the chat before the first paid answer,
 * never silently: until this month's end was `said`, a free model only asks for the free amount.
 */
export const asks = (input: { readonly model: string; readonly state: State | null | undefined; readonly said?: string }) =>
  input.state?.models.includes(input.model) &&
  input.state.card === "ok" &&
  // A plan that pays although the month is not used up pays from the first word.
  !(input.state.pays === "plan" && input.state.used < input.state.limit) &&
  input.said !== input.state.resetsAt
    ? "free"
    : "auto"

// The newest answer for the signed-in account, shared by the screen that asked and the requests that go out.
let newest: { readonly sessionId: string; readonly state: State | null } | undefined

export function remember(sessionId: string, state: State | null) {
  newest = { sessionId, state }
}

export const known = (sessionId: string | undefined) =>
  newest !== undefined && newest.sessionId === sessionId ? newest.state : undefined
