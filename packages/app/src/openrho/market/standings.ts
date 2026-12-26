export type Spend = { readonly app: string; readonly turns: string; readonly usd: number }

export type Standing = { readonly rank?: number; readonly share?: number; readonly spend: readonly Spend[] }

/** What script/model-standings.ts wrote: OpenRouter's published numbers for the models we sell. */
export type Standings = {
  readonly from: string
  readonly to: string
  readonly usedAsOf: string
  readonly paidAsOf: string
  readonly models: Record<string, Standing>
}

/** The row for a model id, if the file has one: a plain object would answer for Object.prototype's keys too. */
export const standingIn = (models: Standings["models"], id: string) =>
  Object.hasOwn(models, id) ? models[id] : undefined

/** How long the sessions were, shortest first, in the source's own names. */
export const TURNS = ["1-turn", "2-9-turns", "10-49-turns", "50-plus-turns"] as const

/** A session's price: under ten cents it needs three decimals, and next to nothing says just that. */
export const sessionPrice = (usd: number) => (usd < 0.001 ? "< $0.001" : `$${usd.toFixed(usd < 0.1 ? 3 : 2)}`)

/** What a longer session usually costs, from the cheapest to the dearest of the programs it was measured in. */
export function longSession(standing: Standing | undefined) {
  const prices = standing?.spend.filter((cell) => cell.turns === "10-49-turns").map((cell) => cell.usd) ?? []

  if (!prices.length) return

  const low = Math.min(...prices)
  const high = Math.max(...prices)
  const [lowText, highText] = [sessionPrice(low), sessionPrice(high)]
  // Compare at the coarser precision the card shows: a pair that rounds to one price is one price, not a range.
  const digits = high < 0.1 ? 3 : 2
  const same = highText === lowText || low.toFixed(digits) === high.toFixed(digits)

  return { low: lowText, high: same ? undefined : highText }
}
