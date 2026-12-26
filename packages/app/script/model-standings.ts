/**
 * Writes src/openrho/market/model-standings.json: where the models we sell stand on OpenRouter in the last 30 days, and
 * what people there paid for a session with them. Both are OpenRouter's own published datasets (CC BY 4.0), read through
 * its API; the app names the source and its date beside every number. Run before a release:
 *
 *   OPENROUTER_API_KEY=... bun script/model-standings.ts
 *
 * It prints the models it found no line for. A new model whose name differs there gets a line in NAMES.
 */
import { PRICES_URL, decodePrices } from "../src/openrho/model-prices"
import type { Standings } from "../src/openrho/market/standings"

type Tokens = { date: string; model_permaslug: string; total_tokens: string }

type Cost = { app_name: string; turn_range: string; model_permaslug: string; median_session_cost_usd: number }

type Meta = { as_of: string; start_date?: string; end_date?: string }

// Ours, where the maker's name there is not simply ours; with a date, one version of a model we sell by that version.
const NAMES = new Map([
  ["deepseek-ai/DeepSeek-V4-Flash-0731", "deepseek-v4-flash-20260731"],
  ["deepseek-ai/DeepSeek-V4-Pro", "deepseek-v4-pro-20260423"],
  ["deepseek-ai/DeepSeek-V4-Pro-0813", "deepseek-v4-pro-20260813"],
  ["nvidia/NVIDIA-Nemotron-3.5-Lightning", "nemotron-3.5-lightning"],
])

const read = async <Row>(path: string): Promise<{ data: Row[]; meta: Meta }> => {
  const response = await fetch(`https://openrouter.ai/api/v1/datasets/${path}`, {
    headers: { authorization: `Bearer ${process.env.OPENROUTER_API_KEY}` },
  })

  if (!response.ok) throw new Error(`${path} answered HTTP ${response.status}`)

  // SAFETY: these dataset endpoints answer with their documented `data` rows and a `meta` block of dates.
  return response.json() as Promise<{ data: Row[]; meta: Meta }>
}

const slug = (id: string) => (id.split("/").at(-1) ?? id).replace(/:free$/, "")

const family = (id: string) => slug(id).replace(/-20\d{6}$/, "")

const same = (id: string) =>
  family(id)
    .toLowerCase()
    .replace(/-(it|instruct)(-\d{4})?$/, "")
    .replace(/[^a-z0-9]/g, "")

const sum = (rows: readonly Tokens[]) => rows.reduce((total, row) => total + Number(row.total_tokens), 0)

// By the month: the two rows a model can have are the two months the last 30 days touch, so together they are the 30 days.
const use = await read<Tokens>("rankings-daily?period=month")

const costs: Cost[] = []

let paid: Meta = { as_of: "" }

for (;;) {
  const page = await read<Cost>(`session-cost?limit=500&offset=${costs.length}`)
  costs.push(...page.data)
  paid = page.meta

  if (page.data.length < 500) break
}

const whole = sum(use.data)

const totals = Map.groupBy(
  use.data.filter((row) => row.model_permaslug !== "other"),
  (row) => family(row.model_permaslug),
)

// Each month lists its first fifty, so a model missing from one of the two had at most what the last one there had.
const least = Map.groupBy(
  use.data.filter((row) => row.model_permaslug !== "other"),
  (row) => row.date,
)

const missed = (rows: readonly Tokens[]) =>
  [...least]
    .filter(([date]) => !rows.some((row) => row.date === date))
    .reduce((total, [, month]) => total + Math.min(...month.map((row) => Number(row.total_tokens))), 0)

const unlisted = missed([])

const order = [...totals]
  .map(([name, rows]) => ({ name, tokens: sum(rows), most: sum(rows) + missed(rows) }))
  .toSorted((a, b) => b.tokens - a.tokens)

// A place is written only when no missing number could change it.
const certain = (row: (typeof order)[number]) =>
  row.tokens > unlisted && order.every((other) => other === row || other.tokens > row.most || other.most < row.tokens)

const models: Standings["models"] = {}

const missing: string[] = []

for (const model of decodePrices(await (await fetch(PRICES_URL)).json()).models) {
  if (model.type && model.type !== "text") continue
  const name = NAMES.get(model.id)

  const fits = (id: string) =>
    name ? (/-20\d{6}$/.test(name) ? slug(id) === name : family(id) === name) : same(id) === same(model.id)

  const place = order.findIndex((row) => certain(row) && (fits(row.name) || (!!name && row.name === family(name))))
  const cells = costs.filter((row) => fits(row.model_permaslug))

  const newest = cells
    .map((row) => slug(row.model_permaslug))
    .toSorted()
    .at(-1)

  const spend = cells.flatMap((row) =>
    slug(row.model_permaslug) === newest
      ? [
          {
            app: row.app_name,
            turns: row.turn_range,
            usd: Number(row.median_session_cost_usd.toPrecision(3)),
          },
        ]
      : [],
  )

  if (place < 0 && !spend.length) {
    missing.push(model.id)
    continue
  }

  models[model.id] =
    place < 0
      ? { spend }
      : { rank: place + 1, share: Number(((order[place].tokens / whole) * 100).toPrecision(2)), spend }
}

const standings: Standings = {
  from: use.meta.start_date ?? "",
  to: use.meta.end_date ?? "",
  usedAsOf: use.meta.as_of.slice(0, 10),
  paidAsOf: paid.as_of.slice(0, 10),
  models,
}

await Bun.write(
  new URL("../src/openrho/market/model-standings.json", import.meta.url),
  `${JSON.stringify(standings, null, 2)}\n`,
)

console.log(`${costs.length} cost lines, ${order.length} models ranked, ${Object.keys(models).length} of ours found`)

console.log(`No line: ${missing.join(", ")}`)
