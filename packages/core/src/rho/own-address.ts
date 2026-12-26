export * as OwnAddress from "./own-address.js"

/** Asks a person's own model address what it is: does it answer, does it take the key, and which models it has. */
import type { Provider } from "@openrho/schema/provider"
import { isRecord } from "@openrho/util/record"
import type { Fetch } from "./device.js"

const WAIT_MS = 20_000
const MOST = 500

/** The address as the engine calls it: no slash at the end, and none of the paths people copy along. */
export function clean(address: string) {
  const text = address.trim()
  const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`)
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) throw new TypeError("Not a web address")
  url.search = ""
  url.hash = ""
  url.pathname = url.pathname.replace(/\/+$/, "").replace(/\/(?:chat\/completions|completions|models|responses)$/, "")
  return url.href.replace(/\/+$/, "")
}

/** Whether two spellings are one address. */
export function same(one: string, other: string) {
  try {
    return clean(one) === clean(other)
  } catch {
    return false
  }
}

const words = (value: unknown) =>
  typeof value === "string" && value.length > 0 && value.length <= 256 ? value : undefined
const whole = (value: unknown) =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined

/** OpenAI's thinking models refuse tools together with thinking on the old chat call: they want the newer one. */
const NEWER_CALL = /(?:^|\/)(?:gpt-(?:[5-9]|\d\d)|o[1-9](?![a-z\d])|codex)/i

/** What the address says about one model, in the names vLLM, OpenRouter, LM Studio and our own list use. Nothing is guessed. */
function model(raw: unknown): Provider.OwnModel | undefined {
  if (!isRecord(raw)) return undefined
  const id = words(raw.id)
  if (!id) return undefined
  const can = isRecord(raw.capabilities) ? raw.capabilities : {}
  const built = isRecord(raw.architecture) ? raw.architecture : {}
  const reads = [raw.modalities, raw.input_modalities, built.input_modalities].find(Array.isArray)
  const context =
    whole(raw.context_length) ?? whole(raw.max_model_len) ?? whole(raw.context_window) ?? whole(raw.max_context_length)
  const images =
    typeof can.vision === "boolean"
      ? can.vision
      : reads
        ? reads.some((item) => item === "image" || item === "vision")
        : undefined
  const levels = Array.isArray(raw.reasoning_efforts) ? raw.reasoning_efforts.flatMap((item) => words(item) ?? []) : []
  return {
    id,
    ...(context ? { context } : {}),
    ...(images === undefined ? {} : { images }),
    ...(levels.length ? { levels: [...new Set(levels)] } : {}),
  }
}

export async function ask(
  input: { address: string; key?: string; headers?: Readonly<Record<string, string>>; model?: string },
  send: Fetch = fetch,
): Promise<Provider.OwnAnswer> {
  const started = performance.now()
  const said = (result: Omit<Provider.OwnAnswer, "address" | "ms" | "models"> & { models?: Provider.OwnModel[] }) => ({
    models: [],
    ...result,
    address,
    ms: Math.round(performance.now() - started),
  })
  let address = input.address.trim()
  try {
    address = clean(address)
  } catch {
    return said({ state: "address" })
  }
  const headers = { ...input.headers, ...(input.key ? { authorization: `Bearer ${input.key}` } : {}) }
  const call = (path: string, init: RequestInit = {}) =>
    send(`${address}${path}`, {
      ...init,
      headers: { ...headers, ...init.headers },
      // A redirect would take the key along to wherever it points.
      redirect: "manual",
      signal: AbortSignal.timeout(WAIT_MS),
    })
  try {
    const listed = await call("/models")
    if (listed.status === 401 || listed.status === 403) return said({ state: "key", status: listed.status })
    const body: unknown = listed.ok ? await listed.json().catch(() => undefined) : undefined
    const rows = Array.isArray(body) ? body : isRecord(body) && Array.isArray(body.data) ? body.data : undefined
    // An empty question costs nothing: an address that knows the newer call complains about it, one that doesn't has nothing there.
    const newer = async (models: Provider.OwnModel[]) => {
      if (!models.some((item) => NEWER_CALL.test(item.id))) return models
      const status = await call("/responses", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }).then(
        (response) => response.status,
        () => 404,
      )
      if (status !== 200 && status !== 400 && status !== 422) return models
      return models.map((item) => (NEWER_CALL.test(item.id) ? { ...item, responses: true } : item))
    }
    if (rows)
      return said({
        state: "ok",
        status: listed.status,
        models: await newer(rows.slice(0, MOST).flatMap((row) => model(row) ?? [])),
      })
    if (!input.model)
      return said({ state: listed.status === 404 || listed.ok ? "models" : "refused", status: listed.status })
    // No list, but a name to try: one short message says as much.
    const answered = await call("/chat/completions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ model: input.model, messages: [{ role: "user", content: "Reply with the word OK." }] }),
    })
    if (answered.status === 401 || answered.status === 403) return said({ state: "key", status: answered.status })
    const reply: unknown = await answered.json().catch(() => undefined)
    if (answered.ok && isRecord(reply) && Array.isArray(reply.choices))
      return said({ state: "ok", status: answered.status, models: await newer([{ id: input.model }]) })
    return said({ state: answered.status === 404 ? "address" : "refused", status: answered.status })
  } catch {
    return said({ state: "silent" })
  }
}
