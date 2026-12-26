import { Room } from "@openrho/core/room"
import { InvalidRequestError, RoomNotFoundError } from "@openrho/protocol/errors"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Api } from "../api"

const missing = (error: Room.NotFoundError) => new RoomNotFoundError({ roomID: error.roomID, message: error.message })
const refused = (error: Room.RefusedError) => new InvalidRequestError({ message: error.message })
const explain = (error: Room.NotFoundError | Room.RefusedError) =>
  error._tag === "Room.NotFoundError" ? missing(error) : refused(error)

export const RoomHandler = HttpApiBuilder.group(Api, "server.room", (handlers) =>
  Effect.gen(function* () {
    const rooms = yield* Room.Service
    const done = HttpApiSchema.NoContent.make()
    return handlers
      .handle("room.list", () => rooms.list().pipe(Effect.map((data) => ({ data }))))
      .handle("room.create", (ctx) => rooms.create(ctx.payload).pipe(Effect.mapError(refused)))
      .handle("room.get", (ctx) => rooms.get(ctx.params.roomID).pipe(Effect.mapError(missing)))
      .handle("room.rename", (ctx) =>
        rooms.rename(ctx.params.roomID, ctx.payload.name).pipe(Effect.mapError(explain), Effect.as(done)),
      )
      .handle("room.remove", (ctx) => rooms.remove(ctx.params.roomID).pipe(Effect.mapError(missing), Effect.as(done)))
      .handle("room.messages", (ctx) =>
        rooms.messages(ctx.params.roomID, ctx.query.after).pipe(
          Effect.mapError(missing),
          Effect.map((data) => ({ data })),
        ),
      )
      .handle("room.send", (ctx) =>
        rooms.send(ctx.params.roomID, ctx.payload.text).pipe(Effect.mapError(explain), Effect.as(done)),
      )
      .handle("room.addMember", (ctx) =>
        rooms.addMember(ctx.params.roomID, ctx.payload).pipe(Effect.mapError(explain), Effect.as(done)),
      )
      .handle("room.removeMember", (ctx) =>
        rooms
          .removeMember(ctx.params.roomID, ctx.params.memberID)
          .pipe(Effect.mapError(missing), Effect.as(done)),
      )
      .handle("room.stop", (ctx) => rooms.stop(ctx.params.roomID).pipe(Effect.mapError(missing), Effect.as(done)))
      .handle("room.goOn", (ctx) => rooms.goOn(ctx.params.roomID).pipe(Effect.mapError(missing), Effect.as(done)))
  }),
)
