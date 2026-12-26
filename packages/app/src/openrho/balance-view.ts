import type { ProviderBalance } from "@openrho/client/promise"
import { RHOBEAR } from "./account"
import type { accountMeter } from "./model"
import { money } from "./panel-model"
import type { T } from "./use-t"

/** Why a key has no reading: not here yet, the read failed, or the list came without it. */
export type WithoutReading = "loading" | "offline" | "not told"

/** The stable words at a row's end; the same reading drives the provider's own page. */
export function balanceWords(reading: ProviderBalance | undefined, t: T, without: WithoutReading = "loading") {
  if (!reading && without !== "not told") return { text: t(`openrho.keys.balance.${without}`) }

  if (!reading || reading.state === "not told") return { text: t("openrho.keys.balance.notTold") }

  if (reading.state === "refused") return { text: t("openrho.keys.balance.refused"), tone: "red" as const }

  if (reading.state === "no credit")
    return {
      text: t(reading.kind === "key limit" ? "openrho.keys.state.keyLimit" : "openrho.keys.balance.noCredit"),
      tone: "amber" as const,
    }

  if (reading.state === "offline") return { text: t("openrho.keys.balance.offline") }

  const left = reading.left === undefined ? undefined : money(reading.left, 2, reading.currency)

  if (left)
    return {
      text: t(reading.kind === "key limit" ? "openrho.keys.balance.leftOnKey" : "openrho.keys.balance.left", {
        amount: left,
      }),
      tone: reading.left !== undefined && reading.left < 1 ? ("amber" as const) : undefined,
    }

  const spent = reading.spent === undefined ? undefined : money(reading.spent, 2, reading.currency)

  if (spent)
    return {
      text: t(reading.period === "today" ? "openrho.keys.balance.spentToday" : "openrho.keys.balance.spentMonth", {
        amount: spent,
      }),
    }

  return { text: t("openrho.keys.balance.notTold") }
}

export const rhobearBalance = (
  credit: { balanceUsd?: number } | null | undefined,
  offline: boolean,
): ProviderBalance | undefined =>
  credit
    ? {
        provider: RHOBEAR,
        connection: "rhobear",
        kind: "account",
        left: credit.balanceUsd,
        at: Date.now(),
        state: credit.balanceUsd === 0 ? "no credit" : "ready",
      }
    : offline
      ? {
          provider: RHOBEAR,
          connection: "rhobear",
          kind: "account",
          at: Date.now(),
          state: "offline",
        }
      : undefined

/**
 * The person's own RHOBEAR account at its row's end. A plan is told in its credits, as in the side bar: with an empty
 * wallet it is not out of credit. "No credit left" is for an account that has neither.
 */
export function rhobearRow(
  meter: ReturnType<typeof accountMeter>,
  credit: { balanceUsd?: number } | null | undefined,
  read: boolean,
  t: T,
) {
  const spent = credit?.balanceUsd === 0

  if (meter?.kind === "plan")
    return {
      words: {
        text: t("openrho.keys.balance.plan", { credit: meter.credit }),
        tone: meter.empty ? ("amber" as const) : undefined,
      },
      empty: meter.empty && spent,
    }

  // An answer that names no amount leaves nothing to say here.
  const silent = spent || (!!credit && credit.balanceUsd === undefined)

  return { words: silent ? undefined : balanceWords(rhobearBalance(credit, read), t), empty: spent }
}

/** The person's own account in the total. A plan's credits are not dollars: with an empty wallet it is not a known $0. */
export function rhobearInTotal(
  meter: ReturnType<typeof accountMeter>,
  credit: { balanceUsd?: number } | null | undefined,
) {
  const reading = rhobearBalance(credit, false)
  if (!reading || meter?.kind !== "plan" || reading.state !== "no credit") return reading

  return { ...reading, state: "ready" as const, left: undefined }
}

/** An amount and the words after it: "3,000 credits" is "3,000" and " credits". Words without an amount in front stay whole. */
export function amountAndWords(text: string) {
  const found = /^(\S*\d\S*)(\s.*)?$/.exec(text)
  if (found) return { amount: found[1]!, words: found[2] ?? "" }

  return { amount: "", words: text }
}

/**
 * A provider whose last answer refused for credit has nothing usable left, whatever its balance endpoint still names:
 * its row, its own page and the total all read this one.
 */
export function usableReading(reading: ProviderBalance | undefined, refused: boolean) {
  if (!refused || reading?.state !== "ready") return reading

  return { ...reading, state: "no credit" as const, kind: "account" as const, left: 0 }
}

/**
 * Only dollars left in an account are added. Spend, unknown readings, other money and a key's own limit (which is not the
 * account's money) count toward the denominator, never as a zero balance.
 */
export function leftSummary(readings: readonly ProviderBalance[], t: T) {
  const amounts = readings.flatMap((reading) => {
    if (reading.kind !== "account") return []

    // What an account without credit still names can't be used, and a debt takes nothing from another account.
    if (reading.state === "no credit") return [0]

    return reading.state === "ready" && !reading.currency && reading.left !== undefined
      ? [Math.max(0, reading.left)]
      : []
  })

  const amount = amounts.length ? money(amounts.reduce((sum, value) => sum + value, 0)) : undefined

  return amount && readings.length
    ? t("openrho.keys.balance.summary", { amount, known: amounts.length, total: readings.length })
    : undefined
}
