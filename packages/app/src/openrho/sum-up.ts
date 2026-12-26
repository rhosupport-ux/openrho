import type { ConfigEntry } from "@openrho/client/promise"
import { ConfigCompaction } from "@openrho/schema/config/compaction"

type Priced = { readonly cost: { readonly tiers?: readonly { readonly tier: { readonly size: number } }[] } }
type Limit = Parameters<typeof ConfigCompaction.ceiling>[0]
export type SumUpModel = Priced & { readonly id: string; readonly provider: { readonly id: string }; readonly limit: Limit }

/** What the person can pick from, as far as the model holds it. */
const POINTS = [50_000, 100_000, 150_000, 200_000, 250_000, 300_000, 400_000, 500_000, 750_000, 1_000_000]

export type Settings = { readonly buffer?: number | string; readonly at?: Readonly<Record<string, number>> }

/** How the settings files stand together, the last word winning, as the engine reads them. */
export const sumUpSettings = (entries: readonly ConfigEntry[]): Settings =>
  entries.reduce<Settings>((settings, entry) => {
    if (entry.type !== "document" || !entry.info.compaction) return settings
    const { buffer, at } = entry.info.compaction

    return { buffer: buffer ?? settings.buffer, at: { ...settings.at, ...at } }
  }, {})

const ref = (model: SumUpModel) => ({ providerID: model.provider.id, id: model.id })

export const sumUpKey = (model: SumUpModel) => `${model.provider.id}/${model.id}`

/** Where this model's chats are summed up now. Undefined when nobody knows what it holds. */
export function sumUpAt(model: SumUpModel, settings: Settings) {
  const at = ConfigCompaction.ceiling(model.limit, settings, ref(model))

  return Number.isFinite(at) ? at : undefined
}

export type Point = { readonly at: number | undefined; readonly shown: number | undefined; readonly pricier?: boolean }

/** The person's own point as the engine takes it: never under the lowest it allows. */
const chosenPoint = (model: SumUpModel, settings: Settings) => {
  const own = settings.at?.[sumUpKey(model)]

  return own === undefined ? undefined : Math.max(own, ConfigCompaction.AT_MIN)
}

/**
 * The choices for one model: by itself first (`at` undefined), then the points below what it holds, then as late as it
 * can. The point before a long chat starts to cost more is marked. A point set by hand in the file is in the list too.
 */
export function points(model: SumUpModel, settings: Settings): Point[] {
  const window = ConfigCompaction.inputWindow(model.limit)
  const own = chosenPoint(model, settings)
  const latest = window - ConfigCompaction.RESERVE_MIN
  const steps = (model.cost.tiers ?? []).map((cost) => cost.tier.size).filter((size) => size < latest)
  const plain = POINTS.filter((point) => point < latest || window <= 0)
  const chosen = own === undefined || own >= latest ? [] : [own]
  const all = [...new Set([...plain, ...steps, ...chosen])].toSorted((a, b) => a - b)

  return [
    { at: undefined, shown: sumUpAt(model, { buffer: settings.buffer }) },
    ...all.map((at) => ({ at, shown: at, ...(steps.includes(at) ? { pricier: true } : {}) })),
    ...(window > 0 && latest >= ConfigCompaction.AT_MIN ? [{ at: window, shown: latest }] : []),
  ]
}

/** The choice that holds now. A number past what the model holds is the last one. */
export function pointNow(model: SumUpModel, settings: Settings) {
  const list = points(model, settings)
  const own = chosenPoint(model, settings)

  if (own === undefined) return list[0]

  return list.find((point) => point.at === own) ?? list.at(-1)!
}
