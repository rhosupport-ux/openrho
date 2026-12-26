import { Option, Schema } from "effect"
import { NotServed } from "@openrho/schema/not-served"
import catalog from "./errors.json"

export type ErrorTranslator = (key: string, vars?: Record<string, string | number>) => string

type Condition = {
  readonly types?: readonly string[]
  readonly status?: readonly number[]
  readonly statusMin?: number
  readonly statusMax?: number
  readonly codes?: readonly string[]
  readonly messages?: readonly string[]
  readonly provider?: readonly string[]
  readonly reset?: boolean
}

type CatalogEntry = {
  readonly id: string
  readonly who: string
  readonly tone: "error" | "warning"
  readonly when: Condition
  readonly words: {
    readonly messageKey: string
    readonly message: string
    readonly actionKey: string
    readonly action: string
  }
  readonly button?: { readonly labelKey: string; readonly label: string; readonly action: string }
  /** What the button that asks once more says, where "Try again" would be wrong. */
  readonly retry?: { readonly labelKey: string; readonly label: string }
}

const entries = catalog.entries as readonly CatalogEntry[]

const byID = new Map(entries.map((entry) => [entry.id, entry]))

const patterns = new Map(
  entries.map((entry) => [entry.id, entry.when.messages?.map((source) => new RegExp(source, "i")) ?? []]),
)

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown))

export type ErrorOptions = {
  /** What the person calls the provider; its id decides, its name is shown. */
  name?: string
  readonly provider?: string
  readonly at?: number
  readonly timeZone?: string
  readonly retry?: { readonly attempt: number; readonly next: number; readonly now?: number }
  readonly translate?: ErrorTranslator
  /** What this person's list calls a model of that provider; nothing when it is not in it. */
  readonly modelName?: (id: string) => string | undefined
}

type Facts = {
  readonly messages: string[]
  readonly codes: string[]
  readonly types: string[]
  readonly tags: string[]
  status?: number
  retryAfterMs?: number
  resetAt?: number
  provider?: string
}

const PROVIDERS: Record<string, string> = {
  openai: "OpenAI",
  "openai-subscription": "OpenAI",
  chatgpt: "OpenAI",
  deepinfra: "DeepInfra",
  "deep-infra": "DeepInfra",
  google: "Google",
  "google-vertex": "Google",
  "google-vertex-messages": "Google",
  gemini: "Google",
  colab: "Google Colab",
  "google-colab": "Google Colab",
  moonshot: "Kimi",
  kimi: "Kimi",
  "moonshot-ai": "Kimi",
  rhobear: "RHOBEAR",
  ollama: "Ollama",
  lmstudio: "LM Studio",
  openrho: "OpenRho",
  "lm-studio": "LM Studio",
  venice: "Venice",
  anthropic: "Anthropic",
  claude: "Claude",
  openrouter: "OpenRouter",
  groq: "Groq",
  cerebras: "Cerebras",
  mistral: "Mistral AI",
  xai: "xAI",
  zai: "Z.ai",
  "zai-coding-plan": "Z.ai",
  togetherai: "Together AI",
  fireworks: "Fireworks AI",
  azure: "Microsoft Azure",
  bedrock: "Amazon Bedrock",
  "amazon-bedrock": "Amazon Bedrock",
}

const HOSTS: ReadonlyArray<readonly [string, string]> = [
  ["openai.com", "openai"],
  ["deepinfra.com", "deepinfra"],
  ["googleapis.com", "google"],
  ["google.com", "google"],
  ["moonshot.ai", "moonshot"],
  ["moonshot.cn", "moonshot"],
  ["rhobear.ai", "rhobear"],
  ["venice.ai", "venice"],
  ["anthropic.com", "anthropic"],
  ["openrouter.ai", "openrouter"],
  ["groq.com", "groq"],
  ["cerebras.ai", "cerebras"],
  ["mistral.ai", "mistral"],
  ["x.ai", "xai"],
  ["z.ai", "zai"],
]

export function providerLabel(value: string | undefined) {
  const id = value?.trim()

  if (!id) return undefined
  const known = PROVIDERS[id.toLowerCase()]

  if (known) return known

  if (/^[a-z0-9._-]+$/i.test(id)) {
    const host = HOSTS.find(([suffix]) => id.toLowerCase().includes(suffix))?.[1]

    if (host) return PROVIDERS[host]
  }

  return id.replace(/[\r\n\t]/g, " ").slice(0, 80)
}

function providerFromHost(value: string) {
  const host = URL.parse(value)?.hostname ?? value
  const id = HOSTS.find(([suffix]) => host === suffix || host.endsWith(`.${suffix}`))?.[1]

  return id ? PROVIDERS[id] : undefined
}

function readFacts(cause: unknown): Facts {
  const facts: Facts = { messages: [], codes: [], types: [], tags: [] }
  const seen = new Set<object>()

  const message = (value: string) => {
    const text = value.trim()

    if (text && !facts.messages.includes(text)) facts.messages.push(text)
  }

  const code = (value: string) => {
    const text = value.trim()

    if (text && text.length < 160 && !facts.codes.includes(text)) facts.codes.push(text)
  }

  const visit = (value: unknown, depth = 0, stringIsMessage = false): void => {
    if (depth > 8 || value === null || value === undefined) return

    if (typeof value === "string") {
      if (stringIsMessage) message(value)
      const parsed = Option.getOrUndefined(decodeJson(value))

      if (parsed !== undefined && parsed !== value) visit(parsed, depth + 1)

      return
    }

    if (typeof value !== "object") return

    if (seen.has(value)) return
    seen.add(value)

    if (value instanceof Error) {
      message(value.message)
      visit(value.cause, depth + 1, true)
    }

    for (const [key, item] of Object.entries(value)) {
      const normalized = key.toLowerCase()

      if ((normalized === "message" || normalized === "detail") && typeof item === "string") message(item)

      if ((normalized === "error" || normalized === "cause") && typeof item === "string") message(item)

      if (
        (normalized === "body" || normalized === "rawbody" || normalized === "responsebody") &&
        typeof item === "string"
      ) {
        const parsed = Option.getOrUndefined(decodeJson(item))
        visit(parsed ?? item, depth + 1, parsed === undefined)
        continue
      }

      if ((normalized === "code" || normalized === "status") && typeof item === "string") code(item)

      if (normalized === "code" && typeof item === "number" && Number.isInteger(item) && item >= 100 && item <= 599)
        facts.status ??= item

      if (normalized === "status" && typeof item === "number" && Number.isInteger(item) && item >= 100 && item <= 599)
        facts.status ??= item

      if ((normalized === "statuscode" || normalized === "status_code") && typeof item === "number")
        facts.status ??= item

      if (normalized === "retryafterms" && typeof item === "number" && Number.isFinite(item) && item >= 0)
        facts.retryAfterMs = item

      if ((normalized === "resetsat" || normalized === "resetat") && typeof item === "string") {
        const at = Date.parse(item)

        if (!Number.isNaN(at)) facts.resetAt = at
      }

      if ((normalized === "provider" || normalized === "providerid") && typeof item === "string")
        facts.provider ??= item

      if ((normalized === "url" || normalized === "baseurl") && typeof item === "string")
        facts.provider ??= providerFromHost(item)

      if (normalized === "retry-after" && typeof item === "string") {
        const seconds = Number(item)

        if (Number.isFinite(seconds) && seconds >= 0) facts.retryAfterMs = seconds * 1000
      }

      if (normalized === "_tag" && typeof item === "string") {
        facts.tags.push(item)
        facts.types.push(item)
      }

      if (normalized === "type" && typeof item === "string") {
        facts.types.push(item)

        if (!["error", "unknown"].includes(item.toLowerCase()) && !item.startsWith("provider.")) code(item)
      }

      if (normalized === "name" && typeof item === "string" && /Error$/.test(item)) {
        facts.tags.push(item)
        facts.types.push(item)
      }

      if (typeof item === "object") visit(item, depth + 1)
    }
  }

  visit(cause, 0, true)

  return facts
}

const normalized = (value: string) => value.trim().toLowerCase()

function matches(entry: CatalogEntry, facts: Facts, provider: string | undefined) {
  const when = entry.when

  if (when.provider && (!provider || !when.provider.some((item) => normalized(item) === normalized(provider))))
    return false

  const checks = [
    !!when.types?.some((wanted) => facts.types.some((value) => normalized(value) === normalized(wanted))),
    !!when.status?.includes(facts.status ?? -1),
    when.statusMin !== undefined &&
      (facts.status ?? -1) >= when.statusMin &&
      (facts.status ?? -1) <= (when.statusMax ?? Number.MAX_SAFE_INTEGER),
    !!when.codes?.some((wanted) => facts.codes.some((value) => normalized(value) === normalized(wanted))),
    patterns.get(entry.id)?.some((pattern) => facts.messages.some((value) => pattern.test(value))) ?? false,
    when.reset === true && facts.resetAt !== undefined,
  ]

  return checks.some(Boolean)
}

function mappedTag(facts: Facts) {
  for (const tag of facts.tags) {
    const direct = catalog.tags[tag as keyof typeof catalog.tags]

    if (direct) return byID.get(direct)
    const suffix = Object.keys(catalog.tags).find((known) => known.endsWith(`.${tag}`))

    if (suffix) return byID.get(catalog.tags[suffix as keyof typeof catalog.tags])
  }
}

function interpolate(source: string, values: Record<string, string | number>) {
  return source.replace(/{{\s*(\w+)\s*}}/g, (_, key: string) => String(values[key] ?? ""))
}

function translate(
  translator: ErrorTranslator | undefined,
  key: string,
  source: string,
  values: Record<string, string | number>,
) {
  const result = translator?.(key, values)

  return !result || result === key ? interpolate(source, values) : result
}

function duration(ms: number) {
  const seconds = Math.max(0, Math.ceil(ms / 1000))

  if (seconds < 60) return `${seconds} ${seconds === 1 ? "second" : "seconds"}`
  const minutes = Math.ceil(seconds / 60)

  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`
  const hours = Math.ceil(minutes / 60)

  return `${hours} ${hours === 1 ? "hour" : "hours"}`
}

function time(at: number, timeZone: string | undefined, withDate = false) {
  return new Intl.DateTimeFormat("en-US", {
    ...(withDate ? { month: "short", day: "numeric" } : {}),
    hour: "numeric",
    minute: "2-digit",
    ...(timeZone ? { timeZone } : {}),
  }).format(at)
}

export function redactErrorText(value: string) {
  return value
    .replace(/\bBearer\s+[^\s,;]+/gi, "Bearer [hidden]")
    .replace(/\b(?:sk|pk|key|token)-[A-Za-z0-9_-]{6,}\b/gi, "[hidden]")
    .replace(/((?:api[_-]?key|access[_-]?token|authorization|password|secret|key)\s*[:=]\s*)[^\s,;&]+/gi, "$1[hidden]")
    .replace(/https?:\/\/[^\s)"']+/gi, "[address removed]")
    .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, "[address removed]")
    .replace(/\b(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}\b/gi, "[address removed]")
    .trim()
}

function safeCode(value: string | undefined) {
  return value && /^[A-Za-z0-9_.:-]{1,100}$/.test(value) ? value : undefined
}

/** Who is named when nobody said which maker it was. */
export const UNNAMED_PROVIDER = "The model provider"

const Failed = Schema.Struct({ response: Schema.Struct({ body: Schema.String }) })
const decodeFailed = Schema.decodeUnknownOption(Failed)

/** The model that could not be served and the one to go on with, by the names this person knows them by. */
function missed(cause: unknown, options: ErrorOptions) {
  const found = NotServed.decode(Option.getOrUndefined(decodeFailed(cause))?.response.body)

  if (!found) return
  const named = options.modelName ?? ((id: string) => (id === found.other?.id ? found.other.name : undefined))
  const other = found.other && named(found.other.id)

  return {
    model: named(found.model) ?? found.model,
    other: found.other && other ? { ...found.other, name: other } : undefined,
  }
}

export function describeError(cause: unknown, options: ErrorOptions = {}) {
  const missing = missed(cause, options)
  const facts = readFacts(cause)
  const explicit = options.provider ?? facts.provider
  const inferred = facts.messages.map(providerFromHost).find(Boolean)
  const provider = options.name ?? providerLabel(explicit) ?? providerLabel(inferred) ?? UNNAMED_PROVIDER

  const entry =
    entries.find(
      (candidate) =>
        candidate.id !== "unknown" && candidate.id !== "openrho-error" && matches(candidate, facts, explicit),
    ) ??
    mappedTag(facts) ??
    byID.get("unknown")!

  const who = entry.who === "provider" ? provider : entry.who === "computer" ? "Your computer" : entry.who

  const wait = options.retry
    ? duration(options.retry.next - (options.retry.now ?? options.at ?? Date.now()))
    : facts.retryAfterMs === undefined
      ? undefined
      : duration(facts.retryAfterMs)

  const reset = facts.resetAt === undefined ? undefined : time(facts.resetAt, options.timeZone, true)
  const values = {
    who,
    provider,
    wait: wait ?? "",
    attempt: options.retry?.attempt ?? 0,
    reset: reset ?? "",
    model: missing?.model ?? "",
    other: missing?.other?.name ?? "",
    price: missing?.other?.price ?? "",
  }
  const retrying = options.retry !== undefined

  const message = retrying
    ? entry.id === "provider-rate-limit"
      ? translate(options.translate, catalog.retry.tooManyKey, catalog.retry.tooMany, values)
      : translate(options.translate, catalog.retry.messageKey, catalog.retry.message, values)
    : translate(options.translate, entry.words.messageKey, entry.words.message, values)

  const action = retrying
    ? translate(options.translate, catalog.retry.actionKey, catalog.retry.action, values)
    : missing?.other
      ? missing.other.price
        ? translate(options.translate, catalog.goOn.dearerKey, catalog.goOn.dearer, values)
        : translate(options.translate, catalog.goOn.actionKey, catalog.goOn.action, values)
      : reset && entry.id === "provider-plan-limit"
        ? translate(options.translate, catalog.planReset.actionKey, catalog.planReset.action, values)
        : wait && entry.id === "provider-rate-limit"
          ? translate(options.translate, catalog.rateWait.actionKey, catalog.rateWait.action, values)
          : translate(options.translate, entry.words.actionKey, entry.words.action, values)

  const raw = facts.messages[0]
  const quote = raw ? redactErrorText(raw).slice(0, 300) : undefined
  const code = safeCode(facts.codes[0]) ?? safeCode(facts.tags[0]) ?? safeCode(facts.types[0]) ?? entry.id
  const codeLine = [facts.status, code].filter(Boolean).join(" ")

  const details = [codeLine, who, options.at === undefined ? undefined : time(options.at, options.timeZone)]
    .filter(Boolean)
    .join(", ")

  return {
    id: entry.id,
    // Something that goes on by itself is no failure yet.
    tone: retrying ? ("warning" as const) : entry.tone,
    who,
    provider,
    message,
    action,
    details,
    quote: entry.id === "unknown" ? quote : undefined,
    button: missing?.other
      ? { label: translate(options.translate, catalog.goOn.labelKey, catalog.goOn.label, values), action: "go-on" }
      : entry.button && {
          label: translate(options.translate, entry.button.labelKey, entry.button.label, values),
          action: entry.button.action,
        },
    retryLabel: entry.retry && translate(options.translate, entry.retry.labelKey, entry.retry.label, values),
    /** The model the button goes on with. */
    other: missing?.other?.id,
    canStop: retrying,
    showReport: entry.id === "unknown",
    retryAfterMs: facts.retryAfterMs,
    resetAt: facts.resetAt,
  }
}

export function errorDetails(cause: unknown, options: ErrorOptions = {}) {
  const result = describeError(cause, options)
  const raw = readFacts(cause).messages[0]

  return [
    result.message,
    result.action,
    `Code: ${result.details}`,
    ...(raw ? [`Maker said: \"${redactErrorText(raw).slice(0, 500)}\"`] : []),
  ].join("\n")
}
