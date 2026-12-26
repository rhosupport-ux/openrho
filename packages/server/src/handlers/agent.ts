import { Agent } from "@openrho/core/agent"
import { AgentOwn } from "@openrho/core/agent/own"
import { Location } from "@openrho/core/location"
import { LocationServiceMap } from "@openrho/core/location-service-map"
import { Plugin } from "@openrho/core/plugin"
import { AbsolutePath } from "@openrho/core/schema"
import { AgentNotFoundError } from "@openrho/protocol/errors"
import { FSUtil } from "@openrho/util/fs-util"
import { Global } from "@openrho/util/global"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Api } from "../api"
import { response } from "../location"

const missing = (agentID: Agent.ID) => new AgentNotFoundError({ agentID, message: `Agent not found: ${agentID}` })

export const AgentHandler = HttpApiBuilder.group(Api, "server.agent", (handlers) =>
  Effect.gen(function* () {
    const global = yield* Global.Service
    const fs = yield* FSUtil.Service
    const locations = yield* LocationServiceMap.Service
    // The person's own agents are global: which names are taken is looked up there too.
    const services = locations.get(Location.Ref.make({ directory: AbsolutePath.make(global.config) }))
    // A disk that refuses is the server's trouble, not the request's.
    const own = <A, E extends { readonly _tag: string }, R>(effect: Effect.Effect<A, E, R>) =>
      effect.pipe(
        Effect.catch((error: E) =>
          error instanceof AgentOwn.NotOwnError ? Effect.fail(missing(error.agentID)) : Effect.die(error),
        ),
        Effect.provideService(Global.Service, global),
        Effect.provideService(FSUtil.Service, fs),
      )

    return handlers
      .handle("agent.list", () => response(Agent.Service.use((agent) => agent.list())))
      .handle(
        "agent.get",
        Effect.fnUntraced(function* (ctx) {
          const agent = yield* Agent.Service.use((service) => service.get(ctx.params.agentID))
          if (!agent) return yield* missing(ctx.params.agentID)
          return yield* response(Effect.succeed(agent))
        }),
      )
      .handle(
        "agent.draft",
        Effect.fnUntraced(function* (ctx) {
          const draft = yield* own(AgentOwn.read(ctx.params.agentID))
          if (!draft) return yield* missing(ctx.params.agentID)
          return draft
        }),
      )
      .handle("agent.save", (ctx) =>
        own(
          // Agents load in the background: right after a start the taken names are not all here yet.
          Plugin.awaitActivation.pipe(Effect.andThen(AgentOwn.save(ctx.payload)), Effect.provide(services)),
        ),
      )
      .handle("agent.picture", (ctx) =>
        own(AgentOwn.picture(ctx.params.agentID, ctx.payload.picture)).pipe(Effect.as(HttpApiSchema.NoContent.make())),
      )
      .handle("agent.remove", (ctx) =>
        own(AgentOwn.remove(ctx.params.agentID)).pipe(Effect.as(HttpApiSchema.NoContent.make())),
      )
  }),
)
