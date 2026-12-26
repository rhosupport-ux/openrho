/** Tokens as a message or a Session reports them. */
export type Tokens = {
  readonly input: number
  readonly output: number
  readonly reasoning: number
  readonly cache: { readonly read: number; readonly write: number }
}

/** What a model costs for a million of each kind of token. */
export type Price = {
  readonly input: number
  readonly output: number
  readonly cache: { readonly read: number; readonly write: number }
}

type Cost = {
  readonly tier?: { readonly type: "context"; readonly size: number }
  readonly input: number
  readonly output: number
  readonly cache?: { readonly read: number; readonly write: number }
}

type Model = {
  readonly providerID: string
  readonly id: string
  readonly cost?: readonly Cost[]
}

/** Our own provider: RHOBEAR and the products it serves under its name. */
const OURS = "rhobear"

const isOurs = (providerID: string) => providerID === OURS || providerID.startsWith(`${OURS}-`)

/** "deepseek-ai/DeepSeek-V4-Pro" and "deepseek-v4-pro" are one model at two doors. */
const plain = (id: string) => (id.split("/").at(-1) ?? id).toLowerCase().replace(/[^a-z0-9]/g, "")

/**
 * A model's list price, from the first entry that is not a context tier. A price of nothing both ways is what the app
 * fills in for a model it knows no price of, so it counts as no price rather than as free.
 */
function listed(model: Model | undefined): Price | undefined {
  const cost = model?.cost?.find((entry) => entry.tier === undefined) ?? model?.cost?.[0]

  if (!cost) return undefined

  const price = {
    input: cost.input,
    output: cost.output,
    cache: { read: cost.cache?.read ?? 0, write: cost.cache?.write ?? 0 },
  }

  return price.input > 0 || price.output > 0 ? price : undefined
}

/**
 * What a model would cost at our price: the same model where we serve it, or else its own list price. Undefined when
 * nobody lists a price for it.
 */
export function priceOf(models: readonly Model[], model: Model): Price | undefined {
  const twin = models.find((item) => isOurs(item.providerID) && plain(item.id) === plain(model.id))

  return listed(twin) ?? listed(models.find((item) => item.providerID === model.providerID && item.id === model.id))
}

/** What these tokens would have cost at a price for a million, or undefined when there is no price to use. */
export function wouldHaveCost(tokens: Tokens, price: Price | undefined): number | undefined {
  if (!price) return undefined

  return (
    (tokens.input * price.input +
      (tokens.output + tokens.reasoning) * price.output +
      tokens.cache.read * price.cache.read +
      tokens.cache.write * price.cache.write) /
    1_000_000
  )
}
