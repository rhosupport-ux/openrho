/** What the account says about this month's free chat (core/rho/free-chat.ts). Every number comes from there. */
export type FreeChat = {
  readonly card: "none" | "ok"
  /** The month's amount and what is used of it, in tokens. */
  readonly limit: number
  readonly used: number
  readonly resetsAt: string
  readonly models: readonly string[]
  /** Who pays the next message on one of these models, and on any other; null is nobody. */
  readonly pays: Payer | null
  readonly paysOther: Payer | null
}

/** "4.91 million", in the person's language. */
export const tokenAmount = (tokens: number, locale: string) =>
  new Intl.NumberFormat(locale, { notation: "compact", compactDisplay: "long", maximumFractionDigits: 2 }).format(tokens)

/**
 * Whether the foot of the side bar shows the credit or the plan. Code always does. Chat has its own meter under the
 * message box, so it does only where that one says nothing: free chat is not there, or a plan pays for it. While that is not known yet, nothing is shown.
 */
export const showsCredit = (side: "chat" | "code", state: FreeChat | null | undefined) =>
  side === "code" || state === null || state?.pays === "plan"

type Payer = "free" | "plan" | "credit"

/** The line under the message box in Chat: before anything is sent, it says who pays. */
export type FreeLine =
  /** The card is not checked yet. `paying`: credit pays until then. A plan stands for a checked card. */
  | { readonly show: "card"; readonly limit: number; readonly paying: boolean }
  /** `soon` while so little is left that the day of the next ones matters. */
  | { readonly show: "left"; readonly limit: number; readonly left: number; readonly soon: boolean }
  /** `by` pays from here on. */
  | { readonly show: "used-up"; readonly by?: "credit" | "plan" }
  /** A model that is never free. */
  | { readonly show: "other"; readonly by?: "credit" | "plan" }

const LITTLE = 0.1

/**
 * Nothing for a key of one's own or a model on this computer: neither is about the free amount. Nothing either while the account did not answer, for a wrong zero would frighten.
 */
export function freeLine(input: {
  readonly state: FreeChat | null | undefined
  /** The model picked, when it runs on the person's RHOBEAR account. */
  readonly model: string | undefined
}): FreeLine | undefined {
  const { state, model } = input

  if (!state || !model) return
  const pays = state.models.includes(model) ? state.pays : state.paysOther

  const by = pays === "credit" || pays === "plan" ? { by: pays } : {}

  if (!state.models.includes(model)) return { show: "other", ...by }

  // A plan that pays from the first word on leaves nothing to say about a free amount.
  if (pays === "plan" && (state.card === "none" || state.used < state.limit)) return

  if (state.card === "none") return { show: "card", limit: state.limit, paying: pays === "credit" }

  if (pays !== "free") return { show: "used-up", ...by }

  const left = Math.max(0, state.limit - state.used)

  return { show: "left", limit: state.limit, left, soon: left < state.limit * LITTLE }
}

/** A model that has no free amount. Not while the account did not answer: then nobody knows yet. */
export const neverFree = (state: FreeChat | null | undefined, model: string) =>
  state ? !state.models.includes(model) : false

/** Whether the next message on this model of the person's RHOBEAR account is free, for the list of models in Chat. */
export const isFreeModel = (state: FreeChat | null | undefined, model: string) =>
  state?.pays === "free" && state.models.includes(model)

/** The card is checked on Stripe's page, outside the app. */
export type CardCheck = "none" | "opening" | "open" | "back" | "failed" | "told"

export type CardEvent = "pressed" | "opened" | "refused" | "returned" | "checked" | "told"

export function cardCheck(state: CardCheck, event: CardEvent): CardCheck {
  if (event === "checked") return "none"

  if (event === "pressed") return state === "opening" ? state : "opening"

  if (event === "opened") return state === "opening" ? "open" : state

  if (event === "refused") return state === "opening" ? "failed" : state

  // The server said why no card helps on this computer.
  if (event === "told") return state === "opening" ? "told" : state

  // Back in the app and the account still has no checked card.
  return state === "open" ? "back" : state
}
