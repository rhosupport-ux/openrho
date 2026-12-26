import type { Guard } from "@openrho/schema/guard"
import { money } from "../panel-model"
import type { T } from "../use-t"

/** One line of the big-job card: what it is called, and what it says. */
export type BigLine = { readonly name: string; readonly text: string }

export interface Words {
  readonly t: T
  /** The model the helpers run on, already named for a person, where the job names one. */
  model?: string
  /** The provider a person's own key is at, already named, where the job names one. */
  provider?: string
  /** The computer the chat runs on, by its name, when that is not this one. */
  computer?: string
  /** Digits grouped as the language writes them. */
  readonly number: (value: number) => string
}

/**
 * What a big job says, from the facts alone: how many helpers, what it makes, what that costs, which purse pays and
 * what is left there. A price nobody knows says so, and a purse that does not say what is left says that.
 */
export function lines(facts: Guard.Big, words: Words): BigLine[] {
  const list: BigLine[] = []
  const { t } = words

  if (facts.helpers !== undefined)
    list.push({
      name: t("openrho.guard.big.row.helpers"),
      text:
        words.model === undefined
          ? t.count("openrho.guard.big.helpers.alone", facts.helpers)
          : t.count("openrho.guard.big.helpers", facts.helpers, { model: words.model }),
    })
  else if (facts.loop === true)
    list.push({ name: t("openrho.guard.big.row.helpers"), text: t("openrho.guard.big.helpers.loop") })

  // A job that makes more than one kind names each, so nobody reads a mixed job as one kind of spend.
  list.push(
    ...made(facts).map((one) => ({
      name: t("openrho.guard.big.row.makes"),
      text:
        one.pieces === undefined
          ? t(`openrho.guard.big.makes.loop.${one.makes}`)
          : t.count(`openrho.guard.big.makes.${one.makes}`, one.pieces),
    })),
  )

  list.push({ name: t("openrho.guard.big.row.price"), text: price(facts, t) })
  list.push({ name: t("openrho.guard.big.row.pays"), text: pays(facts, t, words) })
  const left = rest(facts, t, words)

  if (left !== undefined) list.push({ name: t("openrho.guard.big.row.left"), text: left })

  return list
}

/** Every kind of paid piece the job makes: the one `makes` names, then the others. */
const made = (facts: Guard.Big) =>
  facts.makes === undefined ? [] : [{ makes: facts.makes, pieces: facts.pieces }, ...(facts.also ?? [])]

/** "about $0.60", "about $0.60, or more" when one part has no price, "price not known" when none has. */
function price(facts: Guard.Big, t: T) {
  if (facts.price === undefined) return t("openrho.guard.big.price.unknown")

  return t(facts.atLeast === true ? "openrho.guard.big.price.least" : "openrho.guard.big.price.about", {
    price: dollars(facts.price),
  })
}

/** Dollars in the shape the chat's quiet line uses: two decimals, three only under ten cents. */
const dollars = (value: number) => `$${value.toFixed(value < 0.1 ? 3 : 2)}`

/** Where the money comes from. */
export function pays(facts: Guard.Big, t: T, { provider, computer }: Pick<Words, "provider" | "computer">) {
  if (facts.planFirst === true) return t("openrho.guard.big.pays.planFirst")

  return t(`openrho.guard.big.pays.${facts.purse ?? "unknown"}`, {
    provider: provider ?? "RHOBEAR",
    computer: computer ?? t("openrho.guard.thisComputer"),
  })
}

/** What is left in the purse, or that it does not say. */
export function rest(facts: Guard.Big, t: T, words: Pick<Words, "provider" | "number" | "computer">) {
  if (facts.purse === "local")
    return t("openrho.guard.big.left.here", { computer: words.computer ?? t("openrho.guard.thisComputer") })

  if (facts.left === undefined)
    return t("openrho.guard.big.left.unknown", {
      provider: facts.purse === "key" ? (words.provider ?? "RHOBEAR") : "RHOBEAR",
    })

  if (facts.unit === "calls")
    return t("openrho.guard.big.left.calls", {
      calls: words.number(facts.calls ?? facts.left),
      left: words.number(facts.left),
    })

  if (facts.unit === "credits") return t("openrho.guard.big.left.credits", { left: words.number(facts.left) })

  return t("openrho.guard.big.left.dollars", { amount: money(facts.left) ?? `$${facts.left}` })
}
