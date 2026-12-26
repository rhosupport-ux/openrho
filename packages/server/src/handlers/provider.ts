import { PairedDevices } from "../paired-devices"
import { Bus } from "@openrho/core/bus"
import { Integration } from "@openrho/core/integration"
import { ModelsDev } from "@openrho/core/models-dev"
import { Provider } from "@openrho/core/provider"
import { OwnAddress } from "@openrho/core/rho/own-address"
import { ProviderStanding } from "@openrho/core/provider-standing"
import { ProviderBalance } from "@openrho/core/provider-balance"
import { ForbiddenError, ProviderNotFoundError } from "@openrho/protocol/errors"
import { Credential } from "@openrho/schema/credential"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Api } from "../api"
import { ServerAuth } from "../auth"
import { response } from "../location"
import { guard, Panels } from "./rhobear"

/** A person's keys leave this computer, or their account, only when they sit at it: never for a paired phone. */
const atThisComputer = Effect.gen(function* () {
  if (yield* PairedDevices.Current)
    return yield* new ForbiddenError({ message: "Do this at the computer that has the keys" })
})

/** The key this computer uses for a provider, unless it is for an address of the person's own (a gateway). */
const keyFor = Effect.fnUntraced(function* (item: { id: string; host: string }) {
  const found = yield* ProviderBalance.activeKey(Provider.ID.make(item.id))
  if (!found) return undefined
  const own = found.address !== undefined && ProviderBalance.host(found.address) !== item.host

  return own ? { here: "own address" as const } : { here: "yes" as const, key: found.key }
})

export const ProviderHandler = HttpApiBuilder.group(Api, "server.provider", (handlers) =>
  Effect.gen(function* () {
    const standing = yield* ProviderStanding.Service
    const account = guard(yield* ServerAuth.Config)
    const panels = yield* Panels
    // Global services are taken here: a request is handed only the few that `routes.ts` names.
    const bus = yield* Bus.Service
    const modelsDev = yield* ModelsDev.Service
    return handlers
      .handle(
        "provider.ask",
        Effect.fnUntraced(function* (ctx) {
          const { providerID, env, ...asked } = ctx.payload
          // With a provider named and no key typed, its own stored key is used, at its own address only.
          const stored =
            providerID && !asked.key
              ? yield* Effect.gen(function* () {
                  const provider = yield* (yield* Provider.Service).get(providerID)
                  const address = provider?.settings?.baseURL
                  if (!provider || typeof address !== "string" || !OwnAddress.same(address, asked.address))
                    return undefined
                  const integration = yield* Integration.Service
                  const connection = yield* integration.connection.active(
                    Integration.ID.make(provider.integrationID ?? provider.id),
                  )
                  const value = connection && (yield* integration.connection.resolve(connection))
                  return value?.type === "key" ? value.key : undefined
                }).pipe(Effect.catch(() => Effect.succeed(undefined)))
              : // A key of this computer goes to an address only when the person sits at it.
                env && !asked.key && !(yield* PairedDevices.Current)
                ? process.env[env]
                : undefined
          return yield* Effect.promise(() => OwnAddress.ask({ ...asked, ...(stored ? { key: stored } : {}) }))
        }),
      )
      .handle(
        "provider.oneKey",
        Effect.fnUntraced(function* () {
          const found = yield* account(() => panels.oneKey())
          if (!found) return null
          const providers = yield* Effect.forEach(found.providers, ({ host, ...item }) =>
            Effect.map(keyFor({ id: item.id, host }), (key) => ({
              ...item,
              id: Provider.ID.make(item.id),
              here: key?.here ?? ("no" as const),
            })),
          )

          return { ...found, providers }
        }),
      )
      .handle(
        "provider.oneKeyJoin",
        Effect.fnUntraced(function* (ctx) {
          yield* atThisComputer
          // Read again: where the cloud sends this provider's keys decides whether this one may go.
          const found = yield* account(() => panels.oneKey())
          if (!found) return null
          if (found.account !== ctx.payload.account) return { result: "other account" as const }
          const item = found.readable ? found.providers.find((row) => row.id === ctx.params.providerID) : undefined
          const key = item && (yield* keyFor(item))
          if (key?.here !== "yes") return { result: "no key" as const }

          return yield* account(() => panels.joinOneKey(found.account, ctx.params.providerID, key.key))
        }),
      )
      .handle(
        "provider.oneKeyLeave",
        Effect.fnUntraced(function* (ctx) {
          yield* atThisComputer

          return yield* account(() => panels.leaveOneKey(ctx.query.account, ctx.params.providerID))
        }),
      )
      .handle("provider.refused", () => Effect.map(standing.list(), (data) => ({ data })))
      .handle(
        "provider.balances",
        Effect.fnUntraced(function* () {
          return { data: yield* (yield* ProviderBalance.Service).list() }
        }),
      )
      .handle(
        "provider.balanceAgain",
        Effect.fnUntraced(function* (ctx) {
          return yield* (yield* ProviderBalance.Service).again(ctx.params.providerID)
        }),
      )
      .handle(
        "provider.modelsAgain",
        Effect.fnUntraced(function* (ctx) {
          const provider = yield* (yield* Provider.Service).get(ctx.params.providerID)
          if (!provider)
            return yield* new ProviderNotFoundError({
              providerID: ctx.params.providerID,
              message: `Provider not found: ${ctx.params.providerID}`,
            })
          const integrationID = Integration.ID.make(provider.integrationID ?? provider.id)
          const connection = yield* (yield* Integration.Service).connection.active(integrationID)
          yield* modelsDev.refresh(true).pipe(Effect.forkDetach)
          // What an account switch does is what is wanted here: every list kept for this provider is read anew.
          yield* bus.publish(
            Credential.Event.Switched,
            { integrationID, credentialID: connection?.type === "credential" ? connection.id : null },
            { global: true },
          )

          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "provider.list",
        Effect.fnUntraced(function* () {
          const providers = yield* Provider.Service
          return yield* response(providers.available())
        }),
      )
      .handle(
        "provider.get",
        Effect.fnUntraced(function* (ctx) {
          const providers = yield* Provider.Service
          const provider = yield* providers.get(ctx.params.providerID)
          if (!provider)
            return yield* new ProviderNotFoundError({
              providerID: ctx.params.providerID,
              message: `Provider not found: ${ctx.params.providerID}`,
            })
          return yield* response(Effect.succeed(provider))
        }),
      )
  }),
)
