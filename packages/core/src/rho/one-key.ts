/**
 * One RHOBEAR key for every provider of a person (cloud/src/model-keys.mjs): a provider's key goes into the account,
 * and each RHOBEAR key of that account reaches that provider from then on. A key leaves this computer in `join` only.
 */
import { Option, Schema } from "effect"
import { CloudRefusal, request } from "./account"
import { cloudBase, type Fetch } from "./device"

const Answer = Schema.Struct({
  /** What RHOBEAR takes for a call on a key of the person's own; null for nothing. */
  fee: Schema.NullOr(Schema.Struct({ freeCallsPerMonth: Schema.Finite, perThousandCallsUsd: Schema.Finite })),
  providers: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      label: Schema.String,
      status: Schema.String,
      live: Schema.optional(Schema.Boolean),
      host: Schema.optional(Schema.String),
      last4: Schema.optional(Schema.NullOr(Schema.String)),
    }),
  ),
})
const decode = Schema.decodeUnknownOption(Answer)

/** The providers a key can go in for, and those that are in. Undefined: this cloud does not say what it costs yet. */
export async function read(cloud: string, session: string, send: Fetch = fetch) {
  const answer = Option.getOrUndefined(decode(await request(cloud, session, "/v1/account/model-keys", send)))
  if (!answer) return undefined

  return {
    fee: answer.fee,
    // Only the providers whose keys the cloud proves before it keeps them, and only when it says where they go.
    providers: answer.providers.flatMap((item) =>
      item.live && item.host
        ? [
            {
              id: item.id,
              name: item.label,
              host: item.host,
              joined: item.status === "saved",
              ...(item.last4 ? { tail: item.last4 } : {}),
            },
          ]
        : [],
    ),
  }
}

/** The cloud asks the provider first and keeps a key only once it was taken. Its words are not passed on. */
export async function join(cloud: string, session: string, provider: string, key: string, send: Fetch = fetch) {
  try {
    await request(cloud, session, "/v1/account/model-keys", send, { provider, key })

    return "in" as const
  } catch (error) {
    if (error instanceof CloudRefusal && error.code === "key_refused") return "refused" as const

    if (error instanceof CloudRefusal && error.code === "key_check_failed") return "unproven" as const
    throw error
  }
}

/** Takes it out of the account again. One that is not there any more is out. */
export async function leave(cloud: string, session: string, provider: string, send: Fetch = fetch) {
  const response = await send(`${cloudBase(cloud)}/v1/account/model-keys/${encodeURIComponent(provider)}`, {
    method: "DELETE",
    headers: { authorization: `Bearer ${session}` },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  })
  if (!response.ok && response.status !== 404) throw new CloudRefusal(response.status)
}

export * as OneKey from "./one-key"
