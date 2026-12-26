import { shortDate } from "../panel-model"
import type { T } from "../use-t"
import type { KeepServer } from "./model"

/** Until when a server is paid, or when it is paid again; nothing when the account does not say. */
export function paidWords(server: Pick<KeepServer, "nextBillAt" | "endsAt"> | undefined, t: T, locale: string) {
  const ends = shortDate(server?.endsAt, locale)

  if (ends) return t("openrho.keep.paid.until", { date: ends })
  const next = shortDate(server?.nextBillAt, locale)

  return next ? t("openrho.keep.paid.next", { date: next }) : undefined
}

export function bytesWords(bytes: number, locale: string) {
  const units = ["byte", "kilobyte", "megabyte", "gigabyte"] as const
  let value = bytes
  let unit = 0

  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000
    unit++
  }

  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: units[unit],
    maximumFractionDigits: value < 10 && unit > 0 ? 1 : 0,
  }).format(value)
}

const NAMED = 4

/** The first few by name, and how many more there are. */
export const names = (all: readonly string[], t: T) =>
  all.length > NAMED
    ? t("openrho.keep.more", { names: all.slice(0, NAMED).join(", "), count: all.length - NAMED })
    : all.join(", ")
