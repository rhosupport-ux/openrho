import { LocalModelError, LocalModels } from "@openrho/core/rho/local-models"
import { ForbiddenError, InvalidRequestError } from "@openrho/protocol/errors"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Api } from "../api"
import { PairedDevices } from "../paired-devices"

export const LocalModelHandler = HttpApiBuilder.group(Api, "server.localModel", (handlers) => {
  const here = <A>(work: () => Promise<A> | A) =>
    Effect.gen(function* () {
      if (yield* PairedDevices.Current)
        return yield* new ForbiddenError({ message: "Only the computer itself can do this" })

      return yield* Effect.tryPromise({ try: async () => work(), catch: (cause) => cause }).pipe(
        Effect.catch((cause) =>
          cause instanceof LocalModelError
            ? Effect.fail(new InvalidRequestError({ message: cause.message }))
            : Effect.die(cause),
        ),
      )
    })

  return handlers
    .handle("localModel.get", () => here(LocalModels.state))
    .handle("localModel.search", (ctx) => here(() => LocalModels.search(ctx.query.query ?? "")))
    .handle("localModel.versions", (ctx) => here(() => LocalModels.files(ctx.query.model)))
    .handle("localModel.start", (ctx) =>
      here(() => LocalModels.start(ctx.payload.runner)).pipe(Effect.as(HttpApiSchema.NoContent.make())),
    )
    .handle("localModel.download", (ctx) => here(() => LocalModels.download(ctx.payload)))
    .handle("localModel.stop", (ctx) =>
      here(() => LocalModels.stop(ctx.payload.id)).pipe(Effect.as(HttpApiSchema.NoContent.make())),
    )
    .handle("localModel.quit", () => here(LocalModels.quit).pipe(Effect.as(HttpApiSchema.NoContent.make())))
    .handle("localModel.add", (ctx) =>
      here(() => LocalModels.add(ctx.payload.path)).pipe(Effect.as(HttpApiSchema.NoContent.make())),
    )
    .handle("localModel.remove", (ctx) =>
      here(() => LocalModels.remove(ctx.payload.model)).pipe(Effect.as(HttpApiSchema.NoContent.make())),
    )
})
