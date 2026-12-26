import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"

/** What Settings > About says about the command in the terminal (main/service/command-link.ts). */
export const CommandLinkStatus = Schema.Struct({
  command: Schema.String,
  state: Schema.Literals(["works", "own", "not-yet", "other", "removed"]),
  path: Schema.optional(Schema.String),
  blocked: Schema.optional(Schema.String),
  onPath: Schema.Boolean,
  line: Schema.optional(Schema.String),
  fix: Schema.Literals(["add", "path", "none"]),
})

export type CommandLinkStatus = typeof CommandLinkStatus.Type

/** Nothing where this app has no shared engine folder, such as a development run. */
export const AppCommandLinkStatus = Rpc.make("AppCommandLinkStatus", {
  success: Schema.NullOr(CommandLinkStatus),
})

export const AppAddCommandLink = Rpc.make("AppAddCommandLink", { success: Schema.NullOr(CommandLinkStatus) })

export const AppRemoveCommandLink = Rpc.make("AppRemoveCommandLink", { success: Schema.NullOr(CommandLinkStatus) })

export const CommandLinkRpcs = RpcGroup.make(AppCommandLinkStatus, AppAddCommandLink, AppRemoveCommandLink)
