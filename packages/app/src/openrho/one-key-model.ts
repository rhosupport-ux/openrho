import type { ProviderOneKey } from "@openrho/client/promise"
import { money } from "./panel-model"
import type { T } from "./use-t"

/** What became of one key, as the engine tells it, or that the engine did not answer. */
export type Joining =
  | "in"
  | "refused"
  | "unproven"
  | "other account"
  | "no key"
  | "signed out"
  | "failed"
  /** It was to leave the account, and nobody knows that it did. */
  | "still in"

/** What went wrong with one key, for its row; nothing when it is in. */
export function joinWords(joining: Joining | undefined, name: string, t: T) {
  switch (joining) {
    case undefined:
    case "in":
      return undefined
    case "refused":
      return t("openrho.oneKey.said.refused", { name })
    case "unproven":
      return t("openrho.oneKey.said.unproven", { name })
    case "other account":
    case "signed out":
      return t("openrho.oneKey.said.account")
    case "no key":
      return t("openrho.oneKey.none")
    case "failed":
      return t("openrho.oneKey.said.failed")
    case "still in":
      return t("openrho.oneKey.said.stillIn")
  }
}

/** What RHOBEAR takes for calls on the person's own keys, as the cloud told it just now. */
export function costWords(fee: ProviderOneKey["fee"], t: T) {
  const price = fee && fee.perThousandCallsUsd > 0 ? money(fee.perThousandCallsUsd) : undefined

  return fee && price
    ? t("openrho.oneKey.cost", { free: fee.freeCallsPerMonth.toLocaleString("en-US"), price })
    : t("openrho.oneKey.cost.none")
}
