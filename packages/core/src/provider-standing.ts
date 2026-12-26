export * as ProviderStanding from "./provider-standing.js"

import { Context, Effect, Layer, Schema, Stream } from "effect"
import type { AIError } from "@openrho/ai/effect"
import { Credential } from "@openrho/schema/credential"
import { Provider } from "@openrho/schema/provider"
import type { SessionError } from "@openrho/schema/session-error"
import { SessionEvent } from "@openrho/schema/session-event"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { Bus } from "./bus.js"
import { KV } from "./kv.js"
import { FreeChat } from "./rho/free-chat.js"

const PREFIX = "provider-standing/"

const decode = Schema.decodeUnknownOption(Schema.Struct({ reason: Provider.RefusalReason }))

/**
 * Which providers last refused this computer's account: a key the provider rejects, or an account with no credit. Such
 * a provider is never picked for someone who did not choose it. A later answer from it, or a change to its
 * credentials, clears the refusal.
 */
export interface Interface {
  readonly list: () => Effect.Effect<readonly Provider.Refusal[]>
  /** Records what the failure says about the provider's account; a failure about anything else changes nothing. */
  readonly failed: (providerID: Provider.ID, error: AIError | SessionError.Error) => Effect.Effect<void>
  readonly answered: (providerID: Provider.ID) => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/ProviderStanding") {}

// A model that comes with a RHOBEAR plan is never paid from credit (the cloud's four words for it).
const refusedPlan = (body: string | undefined) => /"plan_(only|payment_due|credits_low|credits_used)"/.test(body ?? "")

/** A 403 is about one model or feature, so only a rejected key and an account without credit count. */
export function refusal(error: AIError | SessionError.Error): Provider.RefusalReason | undefined {
  if ("reason" in error) {
    if (error.reason._tag === "Authentication" && error.reason.http?.status !== 403) return "key"
    // Free chat that waits for a card or for the next month says nothing about the account's credit, nor does a plan's no.
    if (error.reason._tag === "QuotaExceeded")
      return FreeChat.refusedFree(error.reason.body) || refusedPlan(error.reason.body) ? undefined : "credit"
    return
  }
  if (error.type === "provider.auth" && error.status !== 403) return "key"
  if (error.type === "provider.quota") return refusedPlan(error.response?.body) ? undefined : "credit"
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const kv = yield* KV.Service
    const bus = yield* Bus.Service
    const service = Service.of({
      list: Effect.fn("ProviderStanding.list")(function* () {
        const entries = yield* KV.scanAll(kv, PREFIX)
        return entries.flatMap((entry) => {
          const value = decode(entry.value)
          return value._tag === "Some"
            ? [{ providerID: Provider.ID.make(entry.key.slice(PREFIX.length)), reason: value.value.reason }]
            : []
        })
      }),
      failed: Effect.fn("ProviderStanding.failed")(function* (providerID, error) {
        const reason = refusal(error)
        if (reason) yield* kv.set(PREFIX + providerID, { reason })
      }),
      answered: Effect.fn("ProviderStanding.answered")((providerID) => kv.remove(PREFIX + providerID)),
    })
    // A step names its model only when it starts.
    const steps = new Map<string, Provider.ID>()
    yield* bus.subscribe([SessionEvent.Step.Started, SessionEvent.Step.Ended, SessionEvent.Step.Failed]).pipe(
      Stream.runForEach((event) => {
        if (event.type === SessionEvent.Step.Started.type) {
          steps.set(event.data.assistantMessageID, event.data.model.providerID)
          return Effect.void
        }
        const providerID = steps.get(event.data.assistantMessageID)
        steps.delete(event.data.assistantMessageID)
        if (!providerID) return Effect.void
        return event.type === SessionEvent.Step.Failed.type
          ? service.failed(providerID, event.data.error)
          : service.answered(providerID)
      }),
      Effect.forkScoped({ startImmediately: true }),
    )
    yield* bus.subscribe([Credential.Event.Updated, Credential.Event.Switched]).pipe(
      Stream.runForEach((event) => service.answered(Provider.ID.make(event.data.integrationID))),
      Effect.forkScoped({ startImmediately: true }),
    )
    return service
  }),
)

export const node = makeGlobalNode({ service: Service, layer, deps: [Bus.node, KV.node] })
