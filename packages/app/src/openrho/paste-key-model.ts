import type { IntegrationInfo, ModelListOutput } from "@opencode/client/promise"
import { popularProviders } from "@/providers/catalog/order"

/** Key prefixes a provider documents or prints. A bare "sk-" is used by several, so it names nobody. */
const KEY_PREFIXES: readonly [RegExp, string][] = [
  [/^sk-ant-/, "anthropic"],
  [/^sk-or-/, "openrouter"],
  [/^sk-(proj|svcacct|admin)-/, "openai"],
  [/^AIza[\w-]{30,}$/, "google"],
  [/^AQ\.[\w-]{20,}$/, "google"],
  [/^gsk_/, "groq"],
  [/^xai-/, "xai"],
  [/^pplx-/, "perplexity"],
  [/^hf_/, "huggingface"],
  [/^cpk_/, "chutes"],
  [/^nvapi-/, "nvidia"],
  [/^csk-/, "cerebras"],
  [/^fw_/, "fireworks-ai"],
  [/^vck_/, "vercel"],
]

/** The provider a pasted key belongs to, when its shape says so. */
export const keyProvider = (key: string) => KEY_PREFIXES.find(([prefix]) => prefix.test(key.trim()))?.[1]

const rank = (id: string) => (popularProviders.includes(id) ? popularProviders.indexOf(id) : popularProviders.length)

/** The providers one pasted key is enough for: those that also need an address or an account id use the full dialog. */
export const pasteable = (integrations: readonly IntegrationInfo[]) =>
  integrations
    .filter((row) => row.metadata?.source !== "mcp")
    .filter((row) => row.methods.some((method) => method.type === "key" && !method.form?.length))
    .toSorted((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name))

type CatalogModel = ModelListOutput["data"][number]

const TRIES = 3

const price = (model: CatalogModel) => {
  const cost = model.cost.find((item) => item.tier === undefined) ?? model.cost[0]

  // A model with no price listed goes last: it may be anything.
  return cost && (cost.input > 0 || cost.output > 0) ? cost.input + cost.output : Infinity
}

/**
 * The models a new key is tried on: the provider's cheapest that write text, a few of them, since one model can be
 * closed to an account whose key is good.
 */
export const trialModels = (models: readonly CatalogModel[]) =>
  models
    .filter((model) => model.enabled && model.status !== "deprecated")
    .filter((model) => !model.capabilities.output.length || model.capabilities.output.includes("text"))
    .toSorted((a, b) => price(a) - price(b) || b.time.released - a.time.released)
    .slice(0, TRIES)
