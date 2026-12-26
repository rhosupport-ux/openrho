import { Credential } from "@openrho/core/credential"
import { Integration } from "@openrho/core/integration"
import { Location } from "@openrho/core/location"
import { LocationServiceMap } from "@openrho/core/location-service-map"
import { Plugin } from "@openrho/core/plugin"
import { doorOf } from "@openrho/core/rho/key-door"
import { AbsolutePath } from "@openrho/core/schema"
import { ForbiddenError, InvalidRequestError } from "@openrho/protocol/errors"
import { Global } from "@openrho/util/global"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Api } from "../api"
import { ServerAuth } from "../auth"
import { PairedDevices } from "../paired-devices"
import { requireConnectable } from "./integration"

// One answer for every reason a phone is refused: which one it was is nobody's business on the way.
const refused = () => new ForbiddenError({ message: "Not let in" })

export const KeyDoorHandler = HttpApiBuilder.group(Api, "server.keyDoor", (handlers) =>
  Effect.gen(function* () {
    const auth = yield* ServerAuth.Config
    const door = doorOf(yield* PairedDevices.Home)
    const devices = yield* PairedDevices.Service
    const global = yield* Global.Service
    const locations = yield* LocationServiceMap.Service
    // Keys are global, so the policy that may forbid them is read where credential.ts reads it.
    const services = locations.get(Location.Ref.make({ directory: AbsolutePath.make(global.config) }))
    // A phone must not let itself in, and without a password nothing tells a phone from the computer.
    const here = Effect.gen(function* () {
      if (!ServerAuth.required(auth) || (yield* PairedDevices.Current))
        return yield* new ForbiddenError({ message: "Only the computer itself can open the key door" })
    })
    const orRefused = <A>(value: A | undefined) =>
      value === undefined ? Effect.fail(refused()) : Effect.succeed(value)
    const done = HttpApiSchema.NoContent.make()

    return handlers
      .handle("keyDoor.state", () => here.pipe(Effect.map(() => door.state())))
      .handle("keyDoor.open", () =>
        here.pipe(
          Effect.andThen(Effect.promise(() => door.open())),
          Effect.map(() => door.state()),
        ),
      )
      .handle("keyDoor.close", () => here.pipe(Effect.andThen(Effect.promise(() => door.close())), Effect.as(done)))
      .handle("keyDoor.remove", (ctx) =>
        here.pipe(Effect.andThen(devices.remove(PairedDevices.doorPrefix + ctx.params.phoneID)), Effect.as(done)),
      )
      .handle("keyDoor.type", (ctx) => here.pipe(Effect.andThen(Effect.promise(() => door.type(ctx.payload.digits)))))
      .handle("keyDoor.start", () => Effect.suspend(() => orRefused(door.start())))
      .handle("keyDoor.offer", (ctx) => Effect.promise(() => door.offer(ctx.payload)).pipe(Effect.flatMap(orRefused)))
      .handle("keyDoor.lock", () => Effect.suspend(() => orRefused(door.lock())))
      .handle(
        "keyDoor.send",
        Effect.fnUntraced(function* (ctx) {
          const request = yield* orRefused(door.unseal(ctx.payload))
          yield* Effect.promise(() => door.arrived(ctx.payload.phoneKey))
          // Opening it was the question: a phone that isn't let in gets no further than the line above. Through a relay the
          // answer is a hint only; that this is the right computer the phone knows from the four digits (core/rho/key-door.ts).
          if (request.action === "ask") return done
          const integrationID = Integration.ID.make(request.provider)
          const integrations = yield* Integration.Service.pipe(Effect.provide(services), Effect.orDie)
          if (request.action === "pick") {
            const credentials = yield* Credential.Service
            const found = (yield* credentials.list(integrationID)).find((item) => item.id === request.text)
            if (!found)
              return yield* new InvalidRequestError({
                message: "That key is no longer on this computer",
                kind: "key_gone",
              })
            yield* integrations.connection.activate(found.id)
            return done
          }
          const key = request.text.trim()
          if (!/^[\x21-\x7e]{8,512}$/.test(key))
            return yield* new InvalidRequestError({ message: "That isn't an API key", kind: "key_format" })
          // A phone can be the first to ask after a start: the providers are there once the plugins are.
          yield* Plugin.awaitActivation.pipe(Effect.provide(services), Effect.orDie)
          yield* requireConnectable(integrationID).pipe(
            Effect.provide(services),
            Effect.catchTag("FileSystem.DirectoryNotFoundError", Effect.die),
          )
          if (!(yield* integrations.get(integrationID))?.methods.some((method) => method.type === "key"))
            return yield* new InvalidRequestError({
              message: "This provider takes no key here",
              kind: "provider_unknown",
            })
          yield* integrations.connection.key({ integrationID, key, label: `Added from ${request.phone}` }).pipe(
            // Not the reason: it could quote the key.
            Effect.mapError(
              () => new InvalidRequestError({ message: "This computer couldn't save the key", kind: "key_refused" }),
            ),
          )
          return done
        }),
      )
  }),
)
