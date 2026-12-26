import { NextAsks } from "@openrho/core/session/next-asks"
import { Effect, Fiber } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"

export const NextAsksHandler = HttpApiBuilder.group(Api, "server.nextAsks", (handlers) =>
  Effect.gen(function* () {
    const nextAsks = yield* NextAsks.Service
    // Making them outlives the request: somebody who has left the page finds them the next time.
    const scope = yield* Effect.scope
    return handlers.handle("nextAsks.list", (ctx) =>
      Effect.gen(function* () {
        const side = ctx.query.side
        const directory = ctx.query.directory
        if (ctx.query.fresh) {
          const making = yield* nextAsks.refresh({ side, directory }).pipe(Effect.ignore, Effect.forkIn(scope))
          yield* Fiber.join(making)
        }
        return { data: yield* nextAsks.read({ side, directory }) }
      }),
    )
  }),
)
