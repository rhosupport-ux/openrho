import { Schema } from "effect"

/** Every model RHOBEAR sells and its price, readable with no account (rhobear-builds GET /v1/models/prices). */
// The plan models are listed only to a reader that says it can call them (OpenAI's Responses API).
export const PRICES_URL = "https://api.rhobear.ai/v1/models/prices?protocols=responses"

const Price = Schema.NullOr(Schema.Number)

const Row = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  maker: Schema.String,
  inputPerM: Price,
  outputPerM: Price,
  unitPrice: Price,
  unit: Schema.NullOr(Schema.String),
  type: Schema.optional(Schema.String),
  modalities: Schema.optional(Schema.Array(Schema.String)),
  context: Schema.optional(Price),
  /** Not sold through the API: people with a RHOBEAR plan use it, and it counts in their plan at this price. */
  planOnly: Schema.optional(Schema.Boolean),
})

export type PricedModel = typeof Row.Type

export const decodePrices = Schema.decodeUnknownSync(Schema.Struct({ models: Schema.Array(Row) }))

export async function readPrices(send: typeof fetch) {
  const response = await send(PRICES_URL, { credentials: "omit", signal: AbortSignal.timeout(15_000) })

  if (!response.ok) throw new Error(`The price list answered HTTP ${response.status}`)

  return decodePrices(await response.json()).models
}

/** How many models are sold: one that only comes with a plan is not. */
export const soldCount = (models: ReadonlyArray<Pick<PricedModel, "planOnly">>) =>
  models.filter((model) => !model.planOnly).length

/** A model's own page on rhobear.ai; its id keeps the maker's prefix. */
export const modelPage = (id: string) =>
  `https://api.rhobear.ai/buy/api/models/${id.split("/").map(encodeURIComponent).join("/")}`

/** Credit amounts offered beside a balance; "Other" opens the same page with none picked. */
export const TOP_UPS = [10, 15, 25] as const

/** Dollars in one shape everywhere: two decimals, three only under ten cents. */
export const dollars = (value: number) => `$${value.toFixed(value < 0.1 ? 3 : 2)}`

/** What is counted by the minute costs so little there that it is said by the hour. */
export function unitPrice(model: PricedModel) {
  if (model.unitPrice === null) return
  const unit = (model.unit ?? "").replace(/^an? /, "")

  return unit === "minute" ? { price: model.unitPrice * 60, unit: "hour" } : { price: model.unitPrice, unit }
}
