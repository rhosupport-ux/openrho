import { money } from "@/openrho/panel-model"

/**
 * What a model costs per 1M tokens, in and out. The app fills a price the catalog left out with zeros, so a model at
 * zero both ways has no price to show rather than looking free.
 */
export function modelPrice(cost: { input: number; output: number } | undefined) {
  if (!cost || !(cost.input > 0 || cost.output > 0)) return undefined
  const input = money(cost.input, 3)
  const output = money(cost.output, 3)

  return input && output ? { input, output } : undefined
}
