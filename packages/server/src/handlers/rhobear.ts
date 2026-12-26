import { KeepRunning } from "@openrho/core/keep-running/service"
import { RhoPanels } from "@openrho/core/rho/panels"
import { ConflictError, ForbiddenError, ServiceUnavailableError } from "@openrho/protocol/errors"
import { Context, Effect } from "effect"
import { HttpServerRequest } from "effect/http"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"
import { ServerAuth } from "../auth"
import { pairedRequest } from "../middleware/authorization"
import { RemoteAccess } from "../remote-access"

// The cloud's answer, or why it could not be read; never the account session, which stays in core.
export const call = <T>(run: () => Promise<T>) =>
  Effect.tryPromise({
    try: run,
    catch: (error) =>
      new ServiceUnavailableError({
        message: error instanceof Error ? error.message : String(error),
        service: "rhobear",
      }),
  })

// The account panels the routes read; tests swap in their own so they never touch a real sign-in.
export const Panels = Context.Reference<typeof RhoPanels>("@openrho/server/RhoPanels", {
  defaultValue: () => RhoPanels,
})

/**
 * A server started without a password lets any local caller in, so it shows none of the account: not its keys, credit,
 * plan or servers, and it never makes or revokes a key.
 */
export const guard =
  (auth: ServerAuth.Info) =>
  <T>(run: () => Promise<T>) =>
    ServerAuth.required(auth)
      ? call(run)
      : Effect.fail(
          new ForbiddenError({
            message: "The RHOBEAR account needs the server to be started with a password",
          }),
        )

export const RhobearHandler = HttpApiBuilder.group(Api, "server.rhobear", (handlers) =>
  Effect.gen(function* () {
    const auth = yield* ServerAuth.Config
    const guarded = guard(auth)
    const panels = yield* Panels
    const moves = yield* KeepRunning.Service
    /** A phone or browser that was let in here may not send this computer's chats to another one. */
    const own = <A>(act: Effect.Effect<A, KeepRunning.MoveError>) =>
      Effect.gen(function* () {
        if (!ServerAuth.required(auth) || (yield* pairedRequest(yield* HttpServerRequest.HttpServerRequest, auth)))
          return yield* new ForbiddenError({ message: "Only OpenRho on this computer can move its chats" })
        return yield* act.pipe(Effect.mapError((error) => new ConflictError({ message: error.message })))
      })
    const denied = yield* RemoteAccess.make
    return handlers
      .handle("rhobear.keys.list", () => guarded(() => panels.keys()))
      .handle("rhobear.keys.create", (ctx) => guarded(() => panels.createKey(ctx.payload.label)))
      .handle("rhobear.keys.revoke", (ctx) => guarded(() => panels.revokeKey(ctx.params.keyID, ctx.query.account)))
      .handle("rhobear.account", () => guarded(() => panels.account()))
      .handle("rhobear.credit", () => guarded(() => panels.credit()))
      .handle("rhobear.freeChat.get", () => guarded(() => panels.freeChat()))
      .handle("rhobear.freeChat.card", () => guarded(() => panels.freeChatCard()))
      .handle("rhobear.checkout", (ctx) => guarded(() => panels.checkout(ctx.payload)))
      .handle("rhobear.owned", (ctx) => guarded(() => panels.owned(ctx.query.item)))
      .handle("rhobear.deskrho.get", () => guarded(() => panels.deskrho()))
      .handle("rhobear.deskrho.update", (ctx) => guarded(() => panels.switchDeskrho(ctx.payload.agents)))
      .handle("rhobear.deskrho.open", () => guarded(() => panels.openDeskrho()))
      .handle("rhobear.thinking.get", () => guarded(() => panels.thinking()))
      .handle("rhobear.thinking.update", (ctx) => guarded(() => panels.setThinking(ctx.payload.thinking)))
      .handle("rhobear.feedback", (ctx) => guarded(() => panels.feedback(ctx.payload)))
      .handle("rhobear.mcp", () => guarded(() => panels.mcp()))
      .handle("rhobear.servers", () => guarded(() => panels.servers()))
      .handle("rhobear.computers", () => guarded(() => panels.computers()))
      .handle("rhobear.serverOrder", () => guarded(() => panels.serverOrder()))
      .handle("rhobear.tools.use", (ctx) => guarded(() => panels.useTool({ tool: ctx.params.tool, ...ctx.payload })))
      .handle("rhobear.tools.list", () => guarded(() => panels.toolStates()))
      .handle("rhobear.tools.purse", (ctx) => guarded(() => panels.toolPurse(ctx.query.price)))
      .handle("rhobear.picture", (ctx) => guarded(() => panels.drawPictures(ctx.payload)))
      .handle("rhobear.pages.list", () => guarded(() => panels.pages()))
      .handle("rhobear.pages.share", (ctx) => guarded(() => panels.sharePage(ctx.payload.path, ctx.payload.folder)))
      .handle("rhobear.pages.takeBack", (ctx) => guarded(() => panels.takeBackPage(ctx.params.pageID)))
      .handle("rhobear.voice.clones.list", () => guarded(() => panels.voiceClones()))
      .handle("rhobear.voice.clones.create", (ctx) => guarded(() => panels.makeVoiceClone(ctx.payload)))
      .handle("rhobear.voice.clones.sample", (ctx) => guarded(() => panels.voiceCloneSample(ctx.params.cloneID)))
      .handle("rhobear.voice.clones.remove", (ctx) => guarded(() => panels.deleteVoiceClone(ctx.params.cloneID)))
      .handle("rhobear.keepRunning.list", () => own(moves.list))
      .handle("rhobear.keepRunning.servers", () => own(moves.servers))
      .handle("rhobear.keepRunning.look", (ctx) => own(moves.look(ctx.params.sessionID)))
      .handle("rhobear.keepRunning.go", (ctx) =>
        own(moves.go({ sessionID: ctx.params.sessionID, machine: ctx.payload.machine })),
      )
      .handle("rhobear.keepRunning.goWithKeys", (ctx) =>
        own(moves.go({ sessionID: ctx.params.sessionID, ...ctx.payload })),
      )
      .handle("rhobear.keepRunning.back", (ctx) => own(moves.back(ctx.params.sessionID)))
      .handle("rhobear.keepRunning.copy", (ctx) => own(moves.copy(ctx.params.sessionID)))
      .handle("rhobear.keepRunning.giveUp", (ctx) => own(moves.giveUp(ctx.params.sessionID)))
      .handle("rhobear.keepRunning.runHere", (ctx) => own(moves.runHere(ctx.params.sessionID)))
      .handle("rhobear.remote.get", () => guarded(() => panels.remote()))
      .handle("rhobear.remote.update", (ctx) =>
        Effect.gen(function* () {
          const message = ctx.payload.enabled ? yield* denied : undefined
          if (message !== undefined) return yield* new ForbiddenError({ message })
          return yield* guarded(() => panels.setRemote(ctx.payload.enabled))
        }),
      )
      .handle("rhobear.remote.chat.get", (ctx) => guarded(() => panels.remoteChat(ctx.params.sessionID)))
      .handle("rhobear.remote.chat.update", (ctx) =>
        Effect.gen(function* () {
          const message = ctx.payload.open ? yield* denied : undefined
          if (message !== undefined) return yield* new ForbiddenError({ message })
          return yield* guarded(() => panels.setRemoteChat(ctx.params.sessionID, ctx.payload.open))
        }),
      )
      .handle("rhobear.remote.old.get", () => guarded(() => panels.oldWay()))
      .handle("rhobear.remote.old.told", () => guarded(() => panels.toldOldWay()))
      .handle("rhobear.remote.remove", () => guarded(() => panels.removeComputer()))
      .handle("rhobear.profile.get", () => guarded(() => panels.profile()))
      .handle("rhobear.profile.update", (ctx) =>
        guarded(() => panels.setProfile(ctx.payload.account, ctx.payload.revision, ctx.payload.fields)),
      )
      .handle("rhobear.profile.discardDevice", (ctx) =>
        guarded(() => panels.discardDeviceProfile(ctx.payload.revision)),
      )
  }),
)
