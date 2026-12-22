import { cloudBase, type Fetch } from "./device"

export interface InferenceModel { id: string; name: string; vision: boolean; tools: boolean }
const displayable = (value: unknown): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= 256 && !/[\x00-\x1f\x7f-\x9f]/.test(value)

/** Claude on our own Console organization is billed at API rates; the name says so. */
export const CLAUDE_API_RATES_NOTE = "bills at API rates, uses your allowance faster"

/** The cloud answered that this key may not list models: asking again answers the same. */
export class ModelsRefused extends Error {}

/** Read the account's live model list; do not assume unavailable routes can be used. */
export async function listInferenceModels(baseUrl: string, key: string, send: Fetch = fetch): Promise<InferenceModel[]> {
  const response = await send(`${cloudBase(baseUrl)}/models`, {
    headers: { authorization: `Bearer ${key}` }, redirect: "error", signal: AbortSignal.timeout(15_000),
  })
  if (response.status === 401 || response.status === 403) throw new ModelsRefused(`The model catalog request was refused (HTTP ${response.status})`)
  if (!response.ok) throw new Error(`The model catalog request failed (HTTP ${response.status})`)
  const result: unknown = await response.json()
  const data = result && typeof result === "object" ? (result as { data?: unknown }).data : undefined
  if (!Array.isArray(data)) throw new Error("Invalid model catalog response")
  const models = new Map<string, InferenceModel>()
  for (const raw of data) {
    if (!raw || typeof raw !== "object") continue
    const item = raw as { id?: unknown; label?: unknown; available?: unknown; note?: unknown; capabilities?: unknown }
    if (!displayable(item.id) || item.available !== true) continue
    const capabilities = item.capabilities && typeof item.capabilities === "object"
      ? item.capabilities as { vision?: unknown; function_calling?: unknown }
      : {}
    const name = displayable(item.label) ? item.label : item.id
    models.set(item.id, {
      id: item.id,
      name: /^claude-/.test(item.id) && displayable(item.note) ? `${name} (${CLAUDE_API_RATES_NOTE})` : name,
      vision: capabilities.vision === true,
      tools: capabilities.function_calling === true,
    })
  }
  return [...models.values()]
}
