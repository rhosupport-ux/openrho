import { describe, expect, test } from "bun:test"
import type { ProviderBalance } from "@openrho/client/promise"
import { dict } from "@/runtime/i18n/en"
import { amountAndWords, balanceWords, leftSummary, rhobearInTotal, rhobearRow, usableReading } from "./balance-view"
import { accountMeter } from "./model"
import type { T } from "./use-t"

const words: Record<string, string> = dict

const t: T = Object.assign(
  (key: string, params: Record<string, string | number> = {}) =>
    Object.entries(params).reduce(
      (text, [name, value]) => text.replaceAll(`{{${name}}}`, String(value)),
      words[key] ?? key,
    ),
  { count: (key: string, count: number, params?: Record<string, string | number>) => `${key}:${count}:${params}` },
)

const reading = (value: Partial<ProviderBalance>): ProviderBalance => ({
  provider: "openrouter",
  connection: "credential:cred_test",
  at: Date.parse("2026-12-24T12:00:00Z"),
  kind: "account",
  state: "ready",
  ...value,
})

describe("key balance words", () => {
  test("keeps a place while the first read is out", () => {
    expect(balanceWords(undefined, t).text).toBe("…")
    expect(balanceWords(undefined, t, "offline").text).toBe("Can't read it")
    // The list is here and this key is not in it: nothing more will come.
    expect(balanceWords(undefined, t, "not told")).toEqual({ text: "Does not say" })
  })

  test("shows left, monthly spend and today's spend without mixing them", () => {
    expect(balanceWords(reading({ left: 12.4 }), t).text).toBe("$12.40 left")
    expect(balanceWords(reading({ spent: 3.1, period: "month" }), t).text).toBe("$3.10 used this month")
    expect(balanceWords(reading({ spent: 3.1, period: "today" }), t).text).toBe("$3.10 used today")
  })

  test("says when it is the key's own limit, and tells other money as it is", () => {
    expect(balanceWords(reading({ left: 12.4, kind: "key limit" }), t).text).toBe("$12.40 left on this key")
    expect(balanceWords(reading({ left: 88, currency: "CNY" }), t).text).toBe("CN¥88.00 left")
    expect(balanceWords(reading({ left: 88, currency: "points" }), t).text).toBe("88.00 points left")
  })

  test("a low or empty balance is amber, only a refused key is red", () => {
    expect(balanceWords(reading({ left: 0.99 }), t).tone).toBe("amber")
    expect(balanceWords(reading({ state: "no credit", left: 0 }), t)).toMatchObject({
      text: "No credit left",
      tone: "amber",
    })
    expect(balanceWords(reading({ state: "no credit", kind: "key limit", left: 0 }), t)).toMatchObject({
      text: "This key's limit is used up",
      tone: "amber",
    })
    expect(balanceWords(reading({ state: "refused" }), t)).toMatchObject({ text: "Key refused", tone: "red" })
  })

  test("not told, offline and an empty ready answer never invent zero", () => {
    expect(balanceWords(reading({ state: "not told" }), t)).toEqual({ text: "Does not say" })
    expect(balanceWords(reading({ state: "offline" }), t).text).toBe("Can't read it")
    expect(balanceWords(reading({}), t).text).toBe("Does not say")
  })

  test("the sum adds only known left amounts and counts every connected key", () => {
    expect(
      leftSummary(
        [
          reading({ left: 12.4 }),
          reading({ provider: "deepseek", left: 28.8 }),
          reading({ provider: "deepinfra", spent: 900, period: "month" }),
          reading({ provider: "groq", state: "not told" }),
        ],
        t,
      ),
    ).toBe("Left in your accounts: $41.20 in 2 of 4")

    // A key's own limit is not the account's money, and yuan are not dollars.
    expect(
      leftSummary(
        [
          reading({ left: 0.75, kind: "key limit" }),
          reading({ provider: "deepseek", left: 88, currency: "CNY" }),
          reading({ provider: "moonshot", left: 5 }),
        ],
        t,
      ),
    ).toBe("Left in your accounts: $5.00 in 1 of 3")

    // An account without credit is known to be empty, whatever it still names; a debt is not taken from another one.
    expect(
      leftSummary(
        [
          reading({ left: 10 }),
          reading({ provider: "deepseek", state: "no credit", left: 12.4 }),
          reading({ provider: "moonshot", left: -5 }),
        ],
        t,
      ),
    ).toBe("Left in your accounts: $10.00 in 3 of 3")

    expect(leftSummary([reading({ provider: "deepinfra", spent: 3.1 })], t)).toBeUndefined()
    expect(leftSummary([], t)).toBeUndefined()
  })

  test("the RHOBEAR row: a plan is told in its credits, and only an account with neither is out of credit", () => {
    const plan = accountMeter("RHOBEAR · 3,000 plan credits left")
    const spent = accountMeter("RHOBEAR · 0 plan credits left")

    expect(rhobearRow(plan, { balanceUsd: 0 }, true, t)).toMatchObject({
      words: { text: "3,000 plan credits left", tone: undefined },
      empty: false,
    })
    expect(rhobearRow(spent, { balanceUsd: 5 }, true, t)).toMatchObject({ words: { tone: "amber" }, empty: false })
    expect(rhobearRow(spent, { balanceUsd: 0 }, true, t).empty).toBe(true)

    const wallet = accountMeter("RHOBEAR · $12.50 left")
    expect(rhobearRow(wallet, { balanceUsd: 12.5 }, true, t)).toMatchObject({
      words: { text: "$12.50 left" },
      empty: false,
    })
    expect(rhobearRow(undefined, { balanceUsd: 0 }, true, t)).toEqual({ words: undefined, empty: true })
    expect(rhobearRow(undefined, undefined, false, t).words?.text).toBe("…")
    expect(rhobearRow(undefined, undefined, true, t).words?.text).toBe("Can't read it")
    expect(rhobearRow(undefined, {}, true, t)).toEqual({ words: undefined, empty: false })
  })

  test("a provider that refused for credit has nothing usable left", () => {
    const ready = reading({ provider: "deepseek", left: 28.8 })
    const refused = usableReading(ready, true)

    expect(refused).toMatchObject({ state: "no credit", kind: "account", left: 0 })
    expect(usableReading(ready, false)).toBe(ready)
    // A reading that already says nothing is left keeps its own words.
    const empty = reading({ state: "no credit", left: 0 })
    expect(usableReading(empty, true)).toBe(empty)

    expect(refused && leftSummary([reading({ left: 12.5 }), refused], t)).toBe(
      "Left in your accounts: $12.50 in 2 of 2",
    )
  })
})

test("a plan with an empty wallet is not added up as $0.00", () => {
  const plan = accountMeter("RHOBEAR · 3,000 plan credits left")

  expect(leftSummary([rhobearInTotal(plan, { balanceUsd: 0 })!], t)).toBeUndefined()
  expect(leftSummary([rhobearInTotal(plan, { balanceUsd: 0 })!, reading({ left: 28.8 })], t)).toBe(
    "Left in your accounts: $28.80 in 1 of 2",
  )
  // Dollars beside the plan count, and an account without a plan is known to be empty.
  expect(rhobearInTotal(plan, { balanceUsd: 5 })?.left).toBe(5)
  expect(rhobearInTotal(accountMeter("RHOBEAR · $0.00 left"), { balanceUsd: 0 })?.state).toBe("no credit")
})

test("only the amount of a text moves, its words stand", () => {
  expect(amountAndWords("3,000 credits")).toEqual({ amount: "3,000", words: " credits" })
  expect(amountAndWords("$18.42")).toEqual({ amount: "$18.42", words: "" })
  expect(amountAndWords("Out of credit")).toEqual({ amount: "", words: "Out of credit" })
})
