import { Guard } from "@openrho/core/guard"
import { GuardFolder } from "@openrho/core/guard/folder"
import { Session } from "@openrho/core/session"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Api } from "../api"
import { sessionInfo } from "../location"

export const GuardHandler = HttpApiBuilder.group(Api, "server.guard", (handlers) =>
  Effect.gen(function* () {
    const guard = yield* Guard.Service
    const sessions = yield* Session.Service
    const folders = yield* GuardFolder.Service
    const done = HttpApiSchema.NoContent.make()
    return handlers
      .handle("guard.get", () => Effect.all({ state: guard.state(), servers: guard.servers() }))
      .handle("guard.choose", (ctx) => guard.choose({ choice: ctx.payload }))
      .handle("guard.grants", () => guard.grants().pipe(Effect.map((data) => ({ data }))))
      .handle("guard.history", () => guard.history().pipe(Effect.map((data) => ({ data }))))
      .handle("guard.revoke", (ctx) => guard.revoke(ctx.params.grantID).pipe(Effect.as(done)))
      .handle("guard.revokeAll", () => guard.revoke().pipe(Effect.as(done)))
      .handle("guard.folders", () => folders.list().pipe(Effect.map((data) => ({ data }))))
      .handle("guard.folder", (ctx) => folders.answer(ctx.payload).pipe(Effect.as(done)))
      .handle("guard.server", (ctx) => guard.live(ctx.params.host, ctx.payload.live).pipe(Effect.as(done)))
      .handle("guard.chat", (ctx) =>
        sessionInfo(sessions, ctx.params.sessionID).pipe(Effect.andThen(guard.state(ctx.params.sessionID))),
      )
      .handle("guard.chooseChat", (ctx) =>
        sessionInfo(sessions, ctx.params.sessionID).pipe(
          Effect.andThen(guard.choose({ sessionID: ctx.params.sessionID, choice: ctx.payload.choice })),
        ),
      )
  }),
)
