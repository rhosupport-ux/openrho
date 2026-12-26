import { Schema } from "effect"

const Config = Schema.Struct({
  id: Schema.String,
  provider: Schema.String,
  providerName: Schema.optional(Schema.String),
  model: Schema.String,
  city: Schema.String,
  country: Schema.String,
  countryCode: Schema.String,
  locationNote: Schema.optional(Schema.String),
  arch: Schema.String,
  vcpu: Schema.Number,
  memoryGb: Schema.Number,
  storageGb: Schema.Number,
  transfer: Schema.Struct({ allowanceTb: Schema.Number }),
  priceMonthly: Schema.Number,
  inStock: Schema.Boolean,
  orderable: Schema.Boolean,
})

const Catalog = Schema.Struct({
  live: Schema.Boolean,
  configs: Schema.Array(Config),
  sources: Schema.Record(Schema.String, Schema.String),
  ordering: Schema.Record(Schema.String, Schema.Boolean),
})

export type ServerOffer = typeof Config.Type

export const decodeCatalog = Schema.decodeUnknownOption(Catalog)

/** OpenRho alone peaks near half a gigabyte, so a server under this much memory is not listed. */
const MIN_MEMORY_GB = 2

export function catalogOffers(catalog: typeof Catalog.Type) {
  const rows = catalog.configs
    .filter((row) => catalog.sources[row.provider] === "ok" && row.memoryGb >= MIN_MEMORY_GB)
    .map((row) => ({ ...row, orderable: row.orderable && catalog.ordering[row.provider] === true }))

  // Available purchases come first. Within each group, keep the catalog's order.
  return rows.toSorted((a, b) => Number(canBuy(b)) - Number(canBuy(a)) || Number(b.inStock) - Number(a.inStock))
}

export const hasMissingSources = (catalog: typeof Catalog.Type) =>
  !catalog.live || Object.values(catalog.sources).some((state) => state === "error" || state === "stale")

export const canBuy = (row: ServerOffer) => row.inStock && row.orderable

/** The offers worth showing first: the cheapest of each memory size, and only while more money buys more memory. */
export function bestValue(rows: readonly ServerOffer[]) {
  const sorted = rows
    .filter(canBuy)
    .toSorted((a, b) => a.priceMonthly - b.priceMonthly || b.memoryGb - a.memoryGb || b.vcpu - a.vcpu)

  return sorted.filter((row, index) => sorted.slice(0, index).every((cheaper) => cheaper.memoryGb < row.memoryGb))
}

export type ServerFilters = { country: string; memory: string; arch: string; price: string }

export const emptyFilters: ServerFilters = { country: "", memory: "", arch: "", price: "" }

export const PAGE_SIZE = 5

export function filterOffers(rows: readonly ServerOffer[], filters: ServerFilters) {
  return rows.filter(
    (row) =>
      (!filters.country || row.country === filters.country) &&
      (!filters.memory || row.memoryGb >= Number(filters.memory)) &&
      (!filters.arch || row.arch === filters.arch) &&
      (!filters.price || row.priceMonthly <= Number(filters.price)),
  )
}

export const gigabytes = (value: number) => (value >= 1 ? `${value} GB` : `${Math.round(value * 1024)} MB`)

export const money = (value: number) => `$${value.toFixed(Number.isInteger(value) ? 0 : 2)}`

// Catalog place copy from rhobear-builds/cloud/src/billing/servers-page.mjs.
export function placeNote(row: ServerOffer) {
  if (row.countryCode === "CA") return "Abundant hydroelectric power in Québec."

  if (row.countryCode === "FI") return "Predominantly fossil-free electricity."

  if (row.countryCode === "DE" && row.provider === "hetzner") return "Partners sourcing renewable electricity."

  if (row.countryCode === "NL") return "Established European hosting infrastructure."

  return row.locationNote
}
