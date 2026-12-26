import { readSharing, writeSharing } from "@openrho/core/rho/sharing"
import { ForbiddenError } from "@openrho/protocol/errors"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"
import { PairedDevices } from "../paired-devices"

export const SharingHandler = HttpApiBuilder.group(Api, "server.sharing", (handlers) =>
  Effect.gen(function* () {
    const home = yield* PairedDevices.Home

    const here = Effect.gen(function* () {
      if (yield* PairedDevices.Current)
        return yield* new ForbiddenError({ message: "Only the computer itself can change this" })
    })

    return handlers
      .handle("sharing.get", () => here.pipe(Effect.map(() => ({ enabled: readSharing(home) }))))
      .handle("sharing.update", (ctx) =>
        here.pipe(
          Effect.andThen(Effect.sync(() => writeSharing(home, ctx.payload.enabled))),
          Effect.map(() => ({ enabled: readSharing(home) })),
        ),
      )
  }),
)
