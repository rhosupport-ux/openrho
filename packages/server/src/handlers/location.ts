import { InstructionDiscovery } from "@openrho/core/instruction-discovery"
import { Location } from "@openrho/core/location"
import { LocationServiceMap } from "@openrho/core/location-service-map"
import { ServiceUnavailableError } from "@openrho/protocol/errors"
import { Global } from "@openrho/util/global"
import { Cause, Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"

export const LocationHandler = HttpApiBuilder.group(Api, "server.location", (handlers) =>
  Effect.gen(function* () {
    const locations = yield* LocationServiceMap.Service
    const global = yield* Global.Service
    return handlers
      .handle(
        "location.get",
        Effect.fnUntraced(function* () {
          const location = yield* Location.Service
          return new Location.Info({
            directory: location.directory,
            project: location.project,
          })
        }),
      )
      .handle("location.home", () => Effect.succeed({ home: global.home }))
      .handle(
        "location.instructions",
        Effect.fnUntraced(function* () {
          const files = yield* (yield* InstructionDiscovery.Service).list()
          if (!Array.isArray(files)) return { readable: false }
          return { readable: true, length: files.reduce((sum, file) => sum + file.content.length, 0) }
        }),
      )
      .handle(
        "location.instructionsRetry",
        Effect.fnUntraced(function* () {
          return { readable: yield* (yield* InstructionDiscovery.Service).retry() }
        }),
      )
      .handle("location.reload", () =>
        locations.reload.pipe(
          Effect.withSpan("LocationServiceMap.reload"),
          Effect.catchCause((cause) =>
            Cause.hasInterruptsOnly(cause)
              ? Effect.failCause(Cause.fromReasons<never>(cause.reasons.filter(Cause.isInterruptReason)))
              : Effect.fail(new ServiceUnavailableError({ message: Cause.pretty(cause), service: "location" })),
          ),
        ),
      )
  }),
)
