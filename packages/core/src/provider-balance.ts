export * as ProviderBalance from "./provider-balance.js"

import { Context, Effect, Layer, Schema } from "effect"
import { FetchHttpClient } from "effect/http"
import { Provider } from "@openrho/schema/provider"
import { httpFetch } from "@openrho/util/effect/app-node-platform"
import { makeLocationNode } from "@openrho/util/effect/app-node"
import { Integration } from "./integration.js"
import { IntegrationConnection } from "./integration/connection.js"
import { Provider as Providers } from "./provider.js"

const FIVE_MINUTES = 5 * 60_000

/** `address`: where the person's chats go with this key, when it is known. */
type Input = { provider: string; connection: string; key: string; address?: string }
type Answer = Pick<Provider.Balance, "state" | "kind" | "left" | "spent" | "period" | "currency">

const notTold = { state: "not told", kind: "account" } as const

const OpenRouterAnswer = Schema.Struct({
  data: Schema.Struct({
    usage_monthly: Schema.optional(Schema.Finite),
    limit_remaining: Schema.optional(Schema.NullOr(Schema.Finite)),
  }),
})
const DeepSeekAnswer = Schema.Struct({
  is_available: Schema.Boolean,
  balance_infos: Schema.Array(Schema.Struct({ currency: Schema.String, total_balance: Schema.String })),
})
const MoonshotAnswer = Schema.Struct({
  data: Schema.Struct({ available_balance: Schema.Finite }),
})
const DeepInfraAnswer = Schema.Struct({
  months: Schema.Array(Schema.Struct({ period: Schema.String, total_cost: Schema.Finite })),
})

const decode = {
  openrouter: Schema.decodeUnknownOption(OpenRouterAnswer),
  deepseek: Schema.decodeUnknownOption(DeepSeekAnswer),
  moonshot: Schema.decodeUnknownOption(MoonshotAnswer),
  deepinfra: Schema.decodeUnknownOption(DeepInfraAnswer),
}

function answer(provider: string, body: unknown): Answer {
  if (provider === "openrouter") {
    const parsed = decode.openrouter(body)
    if (parsed._tag === "None") return notTold
    const named = parsed.value.data.limit_remaining
    const spent = parsed.value.data.usage_monthly
    if ((named === undefined || named === null) && spent === undefined) return notTold
    // A key whose own limit is used up has nothing left to spend, even when it went a little past zero.
    const left = named === undefined || named === null ? undefined : Math.max(0, named)
    return {
      state: left === 0 ? "no credit" : "ready",
      kind: "key limit",
      ...(left === undefined ? {} : { left }),
      ...(spent === undefined ? {} : { spent, period: "month" as const }),
    }
  }

  if (provider === "deepseek") {
    const parsed = decode.deepseek(body)
    if (parsed._tag === "None") return notTold
    // Not enough for a call, as DeepSeek says it: an amount beside that would promise one, whatever its rows still say.
    if (!parsed.value.is_available) return { state: "no credit", kind: "account" }
    // An account of the Chinese platform is in yuan: its amount is told as it is, never turned into dollars.
    const row = parsed.value.balance_infos.find((item) => item.currency === "USD") ?? parsed.value.balance_infos[0]
    const text = row?.total_balance.trim() ?? ""
    // Only a decimal amount is an amount: Number("") is 0 and Number("0x10") is 16, and neither was told.
    // The one text of an answer that is kept is the three letters a currency has: it could echo the key.
    if (!row || !/^-?\d+(?:\.\d+)?$/.test(text) || !/^[A-Z]{3}$/.test(row.currency)) return notTold
    const left = Number(text)
    // Below zero is a debt: nothing is left, as Moonshot says it.
    if (left < 0) return { state: "no credit", kind: "account" }
    return {
      state: "ready",
      kind: "account",
      left,
      ...(row.currency === "USD" ? {} : { currency: row.currency }),
    }
  }

  if (provider === "moonshot" || provider === "moonshotai") {
    const parsed = decode.moonshot(body)
    if (parsed._tag === "None") return notTold
    const left = parsed.value.data.available_balance
    // Below zero is a debt: nothing is left.
    return { state: left <= 0 ? "no credit" : "ready", kind: "account", left: Math.max(0, left) }
  }

  if (provider === "deepinfra") {
    const parsed = decode.deepinfra(body)
    const month = new Date().toISOString().slice(0, 7).replace("-", ".")
    const row = parsed._tag === "Some" ? parsed.value.months.find((item) => item.period === month) : undefined
    return row ? { state: "ready", kind: "account", spent: row.total_cost / 100, period: "month" } : notTold
  }

  return notTold
}

/** Fixed provider-owned addresses; a configured model base URL is deliberately never consulted. */
const endpoint = (provider: string) => {
  // https://openrouter.ai/docs/api/api-reference/api-keys/get-current-key
  // `/api/v1/credits` is documented at https://openrouter.ai/docs/api/api-reference/credits/get-credits; `/key` is used
  // here because it also distinguishes an ordinary key's own cap from the account total and reports monthly use.
  if (provider === "openrouter") return "https://openrouter.ai/api/v1/key"
  // https://api-docs.deepseek.com/api/get-user-balance/
  if (provider === "deepseek") return "https://api.deepseek.com/user/balance"
  // https://platform.kimi.ai/docs/api/balance
  if (provider === "moonshot" || provider === "moonshotai") return "https://api.moonshot.ai/v1/users/me/balance"
  // https://docs.deepinfra.com/api-reference/billing/usage (`billing:read`; cents become USD)
  if (provider === "deepinfra") {
    const month = new Date().toISOString().slice(0, 7).replace("-", ".")
    return `https://api.deepinfra.com/payment/usage?from=${month}`
  }

  // No request is made for the others. OpenAI costs need an Admin key:
  // https://platform.openai.com/docs/api-reference/usage/costs
  // Anthropic usage and cost need an Admin credential: https://platform.claude.com/docs/en/manage-claude/usage-cost-api
  // Mistral usage needs an Enterprise Admin key: https://docs.mistral.ai/admin/admin-api/usage-metrics
  // Google exposes balance management in AI Studio, not an ordinary-key read: https://ai.google.dev/gemini-api/docs/billing
  // Groq's API reference lists no balance read: https://console.groq.com/docs/api-reference
  // xAI and Z.ai document inference authentication but no ordinary-key balance read:
  // https://docs.x.ai/docs/api-reference and https://docs.z.ai/api-reference/introduction
  return undefined
}

export const host = (url: string) => (URL.canParse(url) ? new URL(url).host : undefined)

/**
 * Reads a free balance or usage endpoint, never a model. Errors and response text are discarded rather than copied into
 * a reading, log or event, because a server can echo the credential. Redirects stay manual so no key crosses origins.
 */
export async function read(input: Input, send: typeof fetch): Promise<Provider.Balance> {
  const base = { provider: Provider.ID.make(input.provider), connection: input.connection, at: Date.now() }
  const url = endpoint(input.provider)
  // A key for the person's own address (a gateway) is not the maker's to see.
  if (!url || (input.address && host(input.address) !== host(url))) return { ...base, ...notTold }

  try {
    const response = await send(url, {
      headers: { authorization: `Bearer ${input.key}` },
      credentials: "omit",
      redirect: "manual",
      signal: AbortSignal.timeout(15_000),
    })
    const failed =
      response.status === 401
        ? ({ state: "refused", kind: "account" } as const)
        : response.status === 402
          ? ({ state: "no credit", kind: "account" } as const)
          : // 403: a good key without the right to read bills, as DeepInfra's ordinary keys are.
            response.status === 403 || response.status === 404 || (response.status >= 300 && response.status < 400)
            ? notTold
            : response.ok
              ? undefined
              : ({ state: "offline", kind: "account" } as const)
    if (failed) return { ...base, ...failed }
    const body = await response.json().catch(() => undefined)
    return { ...base, ...answer(input.provider, body) }
  } catch {
    return { ...base, state: "offline", kind: "account" }
  }
}

/** Shares an in-flight read and keeps a settled one for five minutes, for that key only. `again` is Check again. */
export function createReader(send: typeof fetch) {
  type Entry = { key: string; address?: string; reading: Promise<Provider.Balance>; settledAt?: number }
  const entries = new Map<string, Entry>()

  return (input: Input, again = false) => {
    const current = entries.get(input.provider)
    const same = current?.key === input.key && current.address === input.address
    if (
      current &&
      same &&
      (current.settledAt === undefined || (!again && Date.now() - current.settledAt < FIVE_MINUTES))
    )
      return current.reading

    const entry: Entry = {
      key: input.key,
      address: input.address,
      reading: Promise.resolve().then(() => read(input, send)),
    }
    entries.set(input.provider, entry)
    entry.reading = entry.reading.then((reading) => {
      entry.settledAt = Date.now()
      return reading
    })
    return entry.reading
  }
}

/**
 * The key a provider's chats use now, as its owner pasted it or as this computer's settings hold it, and the address it
 * is for when that is known. Undefined for a sign-in, or without one.
 */
export const activeKey = Effect.fnUntraced(function* (provider: Provider.ID) {
  const integrations = yield* Integration.Service
  const connection = yield* integrations.connection.active(Integration.ID.make(provider))
  if (!connection) return undefined
  // Only a key is read. An OAuth login has no balance address, and resolving one near its expiry would refresh the
  // token: opening the keys page would rotate a sign-in it can never read a balance from.
  if (connection.type === "credential" && connection.method !== "key") return undefined
  const value = yield* integrations.connection.resolve(connection).pipe(Effect.catch(() => Effect.succeed(undefined)))
  const identity = IntegrationConnection.key(connection)
  if (value?.type !== "key" || !identity) return undefined
  const all = yield* (yield* Providers.Service).all()
  const address = all.find((item) => (item.integrationID ?? item.id) === provider)?.settings?.baseURL

  return { connection: identity, key: value.key, ...(typeof address === "string" ? { address } : {}) }
})

/**
 * The keys written in the settings file, by provider, for the amount beside each only: chats use one when no connection
 * goes before it. `activeKey` does not return them, so none can ever be handed to "one key for all".
 */
const writtenKeys = (all: readonly Provider.Info[]) =>
  new Map(
    all.flatMap((item) => {
      const key = item.settings?.apiKey
      if (typeof key !== "string" || !key) return []
      const address = typeof item.settings?.baseURL === "string" ? { address: item.settings.baseURL } : {}

      return [[String(item.integrationID ?? item.id), { connection: "settings", key, ...address }] as const]
    }),
  )

export interface Interface {
  readonly list: () => Effect.Effect<Provider.Balance[]>
  readonly again: (provider: Provider.ID) => Effect.Effect<Provider.Balance | null>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/ProviderBalance") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const integrations = yield* Integration.Service
    const providers = yield* Providers.Service
    const send = yield* FetchHttpClient.Fetch
    const read = createReader(send)
    const one = Effect.fnUntraced(function* (
      provider: Provider.ID,
      written: ReturnType<typeof writtenKeys>,
      again = false,
    ) {
      const found = yield* Effect.gen(function* () {
        const active = yield* activeKey(provider)
        const key = written.get(provider)
        if (active || !key) return active

        return (yield* integrations.connection.active(Integration.ID.make(provider))) ? undefined : key
      }).pipe(
        Effect.provideService(Integration.Service, integrations),
        Effect.provideService(Providers.Service, providers),
      )

      return found ? yield* Effect.promise(() => read({ provider, ...found }, again)) : null
    })

    return Service.of({
      list: Effect.fn("ProviderBalance.list")(function* () {
        const written = writtenKeys(yield* providers.all())
        // A provider written only in the settings file need not have an integration, and may still hold a key.
        const ids = new Set<string>([...(yield* integrations.list()).map((item) => item.id), ...written.keys()])
        const readings = yield* Effect.forEach(ids, (id) => one(Provider.ID.make(id), written), {
          concurrency: "unbounded",
        })
        return readings.filter((reading) => reading !== null)
      }),
      again: (provider) =>
        providers.all().pipe(Effect.flatMap((all) => one(provider, writtenKeys(all), true))),
    })
  }),
)

export const node = makeLocationNode({ service: Service, layer, deps: [Integration.node, Providers.node, httpFetch] })
