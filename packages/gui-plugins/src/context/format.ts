export function createSessionContextFormatter(locale: string) {
  // The fields luxon's DATETIME_MED preset passed to Intl; output is identical.
  const dateTime = new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  })

  const usd = new Intl.NumberFormat(locale, { style: "currency", currency: "USD" })

  return {
    /** What a chat cost. Nothing spent is either free or not known, and "$0.00" would claim the first. */
    cost(value: number) {
      if (value <= 0) return undefined

      return value < 0.005 ? `<${usd.format(0.01)}` : usd.format(value)
    },
    /** A price, which may be nothing: what a chat would have cost at a price of nothing is $0.00, not unknown. */
    usd(value: number) {
      if (value === 0) return usd.format(0)

      return value < 0.005 ? `<${usd.format(0.01)}` : usd.format(value)
    },
    number(value: number | null | undefined) {
      if (value === undefined) return "—"

      if (value === null) return "—"

      return value.toLocaleString(locale)
    },
    percent(value: number | null | undefined) {
      if (value === undefined) return "—"

      if (value === null) return "—"

      return value.toLocaleString(locale) + "%"
    },
    time(value: number | undefined) {
      if (!value) return "—"

      return dateTime.format(value)
    },
  }
}
