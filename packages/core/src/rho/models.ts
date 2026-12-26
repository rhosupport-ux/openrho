import { cloudBase, type Fetch } from "./device"
import { exactNames } from "./model-name"

export interface InferenceModel {
  id: string
  name: string
  vision: boolean
  tools: boolean
  /** Left out when the cloud does not say: a guess would be shown as a fact. */
  context?: number
  /** The thinking levels that were seen to make a difference, in the cloud's order. */
  efforts?: string[]
  /** The level the model's maker recommends; used until the person picks another. */
  recommended?: string
  /** Answered on OpenAI's Responses API, not on chat completions: the models that come with a plan. */
  responses?: boolean
  /** Called on the maker's Messages API, which must be told a longest answer: `output` is the model's whole. */
  messages?: boolean
  output?: number
  planOnly?: boolean
}

type CloudRow = {
  id: string
  /** The cloud's label, or the id when the cloud has none. */
  label: string
  vision: boolean
  tools: boolean
  note?: unknown
  context?: unknown
  efforts: string[]
  recommended?: string
  responses: boolean
  messages: boolean
  output: unknown
  planOnly: boolean
}
const displayable = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 256 && !/[\x00-\x1f\x7f-\x9f]/.test(value)

/** Claude on our own Console organization is billed at API rates; the name says so. */
export const CLAUDE_API_RATES_NOTE = "bills at API rates, uses your allowance faster"

/** What a model's name says of who pays: the plan alone, or Claude at API rates. */
const said = (row: CloudRow, name: string) => {
  if (row.planOnly) return `${name} (with a plan)`
  return /^claude-/.test(row.id) && displayable(row.note) ? `${name} (${CLAUDE_API_RATES_NOTE})` : name
}

/** The cloud answered that this key may not list models: asking again answers the same. */
export class ModelsRefused extends Error {}

/** Read the account's live model list; do not assume unavailable routes can be used. */
export async function listInferenceModels(baseUrl: string, key: string, send: Fetch = fetch): Promise<InferenceModel[]> {
  // Plan models are listed only to a reader that says it can call them; an older cloud ignores the words. One word to a
  // parameter: a cloud that knows only the first still reads it.
  const response = await send(`${cloudBase(baseUrl)}/models?protocols=responses&protocols=messages`, {
    headers: { authorization: `Bearer ${key}` }, redirect: "error", signal: AbortSignal.timeout(15_000),
  })
  if (response.status === 401 || response.status === 403) throw new ModelsRefused(`The model catalog request was refused (HTTP ${response.status})`)
  if (!response.ok) throw new Error(`The model catalog request failed (HTTP ${response.status})`)
  const result: unknown = await response.json()
  const data = result && typeof result === "object" ? (result as { data?: unknown }).data : undefined
  if (!Array.isArray(data)) throw new Error("Invalid model catalog response")
  const rows = new Map<string, CloudRow>()
  for (const raw of data) {
    if (!raw || typeof raw !== "object") continue
    const item = raw as { id?: unknown; max_output_tokens?: unknown; protocol?: unknown; plan_only?: unknown; label?: unknown; available?: unknown; note?: unknown; capabilities?: unknown; context_length?: unknown; reasoning_efforts?: unknown; recommended_effort?: unknown }
    if (!displayable(item.id) || item.available !== true) continue
    const capabilities = item.capabilities && typeof item.capabilities === "object"
      ? item.capabilities as { vision?: unknown; function_calling?: unknown }
      : {}
    const efforts = Array.isArray(item.reasoning_efforts) ? [...new Set(item.reasoning_efforts.filter(displayable))] : []
    // A model that can think does so in our own apps. Where its maker names no level the ruling is "high".
    const recommended = efforts.find((effort) => effort === item.recommended_effort) ?? efforts.find((effort) => effort === "high")
    rows.set(item.id, {
      id: item.id,
      label: displayable(item.label) ? item.label : item.id,
      vision: capabilities.vision === true,
      tools: capabilities.function_calling === true,
      note: item.note,
      context: item.context_length,
      efforts,
      recommended,
      responses: item.protocol === "responses",
      messages: item.protocol === "messages",
      output: item.max_output_tokens,
      planOnly: item.plan_only === true,
    })
  }
  const listed = [...rows.values()]
  const names = exactNames(listed)
  return listed.map((row, index) => ({
    id: row.id,
    name: said(row, names[index]!),
    vision: row.vision,
    tools: row.tools,
    ...(typeof row.context === "number" && Number.isSafeInteger(row.context) && row.context > 0 ? { context: row.context } : {}),
    ...(row.efforts.length ? { efforts: row.efforts } : {}),
    ...(row.recommended ? { recommended: row.recommended } : {}),
    ...(row.responses ? { responses: true } : {}),
    ...(row.messages ? { messages: true } : {}),
    ...(row.messages && typeof row.output === "number" && Number.isSafeInteger(row.output) && row.output > 0 ? { output: row.output } : {}),
    ...(row.planOnly ? { planOnly: true } : {}),
  }))
}
