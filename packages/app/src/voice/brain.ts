/** Which model a call with Rho thinks with, and how much it can be trusted to do. */
export type BrainModel = {
  readonly id: string
  readonly name: string
  readonly provider: { readonly id: string }
  readonly capabilities?: { readonly toolcall?: boolean; readonly input?: { readonly text?: boolean } }
  readonly status?: string
}

/** The least thinking a model offers, by the names of its levels: in a talk somebody waits for the first word. */
export const leastThinking = (levels: readonly string[]) =>
  ["none", "off", "minimal", "low"].find((level) => levels.includes(level))

export type BrainChoice = { readonly providerID: string; readonly modelID: string }

export type CallBrain<Model extends BrainModel> = {
  readonly model: Model
  /** "small": a model too small for ten tools gets four, each checked. "none": it talks and sums up only. */
  readonly tools: "full" | "small" | "none"
  readonly why: "chosen" | "ours" | "local" | "first"
}

const OURS = "rhobear"

const SMALL_BILLIONS = 4

/** The person's own choice while it is there; else ours, else one on this computer, else the first that can use tools. */
export function pickCallBrain<Model extends BrainModel>(
  models: readonly Model[],
  options: { readonly chosen?: BrainChoice; readonly local?: (providerID: string) => boolean } = {},
): CallBrain<Model> | undefined {
  const { chosen, local = () => false } = options
  const talks = models.filter((model) => model.capabilities?.input?.text !== false)
  const picked = chosen && talks.find((model) => model.provider.id === chosen.providerID && model.id === chosen.modelID)
  const able = talks.filter((model) => model.capabilities?.toolcall !== false)

  const found: readonly [Model | undefined, CallBrain<Model>["why"]][] = [
    [picked, "chosen"],
    [able.find((model) => model.provider.id === OURS), "ours"],
    [talks.find((model) => local(model.provider.id)), "local"],
    [able[0] ?? talks[0], "first"],
  ]

  const [model, why] = found.find((entry) => entry[0]) ?? []

  return model && why ? { model, why, tools: tools(model, local(model.provider.id)) } : undefined
}

function tools(model: BrainModel, local: boolean): CallBrain<BrainModel>["tools"] {
  if (model.capabilities?.toolcall === false) return "none"
  const billions = /(?:^|[^\d.])(\d+(?:\.\d+)?)\s?b\b/i.exec(`${model.name} ${model.id}`)?.[1]

  return local && billions && Number(billions) < SMALL_BILLIONS ? "small" : "full"
}
