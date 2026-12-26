import type { SessionMessageAssistantTool, SessionMessageInfo } from "@openrho/client/promise"
import { currentToolMetadata } from "@openrho/session-ui/message/tool-state"
import { toolName } from "@openrho/session-ui/timeline/facts"
import { Option, Schema } from "effect"

const Made = Schema.Struct({
  sessionID: Schema.String,
  verdict: Schema.Literals(["no", "tight"]),
  needsGb: Schema.Finite,
  hasGb: Schema.Finite,
  /** The graphics card's memory is meant. */
  graphics: Schema.optional(Schema.Boolean),
  ours: Schema.Struct({
    state: Schema.Literals(["ready", "models", "signed_out", "no_tool"]),
    priceUsd: Schema.optional(Schema.Finite),
  }),
  creditUsd: Schema.optional(Schema.Finite),
  ownModel: Schema.optional(Schema.Struct({ name: Schema.String })),
})

export type ThisComputerMade = typeof Made.Type & { readonly at: number }

const decode = Schema.decodeUnknownOption(Made)

/** The tool's answer when the computer cannot carry the work well; one that runs well, or is not known, draws no card. */
export function thisComputerMade(tool: SessionMessageAssistantTool): ThisComputerMade | undefined {
  if (toolName(tool.name) !== "this_computer") return
  const metadata = currentToolMetadata(tool)
  const made = Option.getOrUndefined(decode(metadata))

  if (!made) return

  // The card is there once the call is done: what was written while it ran answered something else. A call flattened
  // out of a script carries the script's time, which has no end until the script ends; a card made then would take the
  // script's start for its answer time and lose its buttons, so it waits for the script.
  if (metadata.fromExecute === true && tool.time.completed === undefined) return

  return { ...made, at: tool.time.completed ?? tool.time.created }
}

/** Whether the person has written since: the card was a question, and that was the answer. */
export const answered = (made: ThisComputerMade, messages: readonly SessionMessageInfo[]) =>
  messages.some((message) => message.type === "user" && message.time.created > made.at)

export type ThisComputerChoice = "let" | "try" | "leave"

export const ANSWER_KEY = {
  let: "openrho.computer.answer.let",
  try: "openrho.computer.answer.try",
  leave: "openrho.computer.answer.leave",
} as const satisfies Record<ThisComputerChoice, ThisComputerKey>

export type ThisComputerKey =
  | "openrho.computer.no"
  | "openrho.computer.no.graphics"
  | "openrho.computer.tight"
  | "openrho.computer.tight.graphics"
  | "openrho.computer.ours"
  | "openrho.computer.ours.price"
  | "openrho.computer.models"
  | "openrho.computer.left"
  | "openrho.computer.left.none"
  | "openrho.computer.signIn"
  | "openrho.computer.ownKey"
  | "openrho.computer.answer.let"
  | "openrho.computer.answer.try"
  | "openrho.computer.answer.leave"

export type Translate = (key: ThisComputerKey, params?: Record<string, string | number | boolean>) => string | undefined

const money = (value: number) => `$${value.toFixed(value > 0 && value < 0.1 ? 3 : 2).replace(/(\.\d\d)0$/, "$1")}`

export function verdictText(t: Translate, made: ThisComputerMade) {
  const key = made.verdict === "no" ? "openrho.computer.no" : "openrho.computer.tight"

  return t(made.graphics ? `${key}.graphics` : key, { needs: made.needsGb, has: made.hasGb })
}

/** The other ways, a line each: the person's own key first, then RHOBEAR with its price and what is left. */
export function ways(t: Translate, made: ThisComputerMade) {
  return [
    made.ownModel ? t("openrho.computer.ownKey", { model: made.ownModel.name }) : undefined,
    offerText(t, made),
  ].filter((line): line is string => !!line)
}

function offerText(t: Translate, made: ThisComputerMade) {
  if (made.ours.state === "signed_out") return t("openrho.computer.signIn")

  if (made.ours.state === "models") return t("openrho.computer.models")

  if (made.ours.state !== "ready") return
  const price = made.ours.priceUsd
  const credit = made.creditUsd

  return [
    price === undefined ? t("openrho.computer.ours") : t("openrho.computer.ours.price", { price: money(price) }),
    // A free tool asks nothing of the credit: saying what is left would only suggest it cannot be used.
    price === 0 || credit === undefined
      ? undefined
      : credit > 0
        ? t("openrho.computer.left", { credit: money(credit) })
        : t("openrho.computer.left.none"),
  ]
    .filter(Boolean)
    .join(" ")
}

export const canLet = (made: ThisComputerMade) =>
  made.ours.state === "ready" && (made.ours.priceUsd === 0 || made.creditUsd !== 0)

export const needsCredit = (made: ThisComputerMade) =>
  made.ours.state === "ready" && made.ours.priceUsd !== 0 && made.creditUsd === 0

export const needsSignIn = (made: ThisComputerMade) => made.ours.state === "signed_out"
