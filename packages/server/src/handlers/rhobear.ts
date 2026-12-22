import { RhoPanels } from "@opencode/core/rho/panels"
import { ForbiddenError, ServiceUnavailableError } from "@opencode/protocol/errors"
import { Context, Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"
import { ServerAuth } from "../auth"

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
export const Panels = Context.Reference<typeof RhoPanels>("@opencode/server/RhoPanels", {
  defaultValue: () => RhoPanels,
})

export const RhobearHandler = HttpApiBuilder.group(Api, "server.rhobear", (handlers) =>
  Effect.gen(function* () {
    const auth = yield* ServerAuth.Config
    const panels = yield* Panels
    // A server started without a password lets any local caller in, so it shows none of the account: not its keys,
    // credit, plan or servers, and it never makes or revokes a key.
    const guarded = <T>(run: () => Promise<T>) =>
      ServerAuth.required(auth)
        ? call(run)
        : Effect.fail(
            new ForbiddenError({
              message: "The RHOBEAR account needs the server to be started with a password",
            }),
          )
    return handlers
      .handle("rhobear.keys.list", () => guarded(() => panels.keys()))
      .handle("rhobear.keys.create", (ctx) => guarded(() => panels.createKey(ctx.payload.label)))
      .handle("rhobear.keys.revoke", (ctx) => guarded(() => panels.revokeKey(ctx.params.keyID, ctx.query.account)))
      .handle("rhobear.account", () => guarded(() => panels.account()))
      .handle("rhobear.credit", () => guarded(() => panels.credit()))
      .handle("rhobear.mcp", () => guarded(() => panels.mcp()))
      .handle("rhobear.servers", () => guarded(() => panels.servers()))
      .handle("rhobear.remote.get", () => guarded(() => panels.remote()))
      .handle("rhobear.remote.update", (ctx) => guarded(() => panels.setRemote(ctx.payload.enabled)))
      .handle("rhobear.remote.remove", () => guarded(() => panels.removeComputer()))
      .handle("rhobear.profile.get", () => guarded(() => panels.profile()))
      .handle("rhobear.profile.update", (ctx) =>
        guarded(() => panels.setProfile(ctx.payload.account, ctx.payload.revision, ctx.payload.fields)),
      )
      .handle("rhobear.profile.discardDevice", (ctx) => guarded(() => panels.discardDeviceProfile(ctx.payload.revision)))
  }),
)
