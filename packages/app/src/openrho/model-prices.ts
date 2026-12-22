import { Schema } from "effect"

/** Every model RHOBEAR sells and its price, readable with no account (rhobear-builds GET /v1/models/prices). */
export const PRICES_URL = "https://api.rhobear.ai/v1/models/prices"

const Price = Schema.NullOr(Schema.Number)

const Row = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  maker: Schema.String,
  inputPerM: Price,
  outputPerM: Price,
  unitPrice: Price,
  unit: Schema.NullOr(Schema.String),
})

export type PricedModel = typeof Row.Type

export const decodePrices = Schema.decodeUnknownSync(Schema.Struct({ models: Schema.Array(Row) }))

export async function readPrices(send: typeof fetch) {
  const response = await send(PRICES_URL, { credentials: "omit", signal: AbortSignal.timeout(15_000) })

  if (!response.ok) throw new Error(`The price list answered HTTP ${response.status}`)

  return decodePrices(await response.json()).models
}

/** A model's own page on rhobear.ai; its id keeps the maker's prefix. */
export const modelPage = (id: string) =>
  `https://api.rhobear.ai/buy/api/models/${id.split("/").map(encodeURIComponent).join("/")}`

/** Credit amounts offered beside a balance; "Other" opens the same page with none picked. */
export const TOP_UPS = [10, 15, 25] as const
