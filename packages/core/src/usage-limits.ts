export * as UsageLimits from "./usage-limits.js"

import { UsageLimits } from "@opencode/schema/usage-limits"
import { makeLocationNode } from "@opencode/util/effect/app-node"
import { Context, Effect, Layer, Schema } from "effect"

export const Info = UsageLimits.Info
export type Info = UsageLimits.Info

export class UnavailableError extends Schema.TaggedError<UnavailableError>()("UsageLimits.UnavailableError", {
  message: Schema.String,
}) {}

export interface Interface {
  /** Workspace usage limits for this location. OpenRho has no workspace service yet, so there are none. */
  readonly get: () => Effect.Effect<Info | undefined, UnavailableError>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/UsageLimits") {}

// OpenRho is a hard fork: it never calls OpenCode's servers, so OpenCode Console's Go allowance and budgets are not
// read, and a Console sign-in saved by an earlier version is never resolved or sent anywhere.
export const layer = Layer.succeed(Service, Service.of({ get: () => Effect.succeed(undefined) }))

export const node = makeLocationNode({ service: Service, layer, deps: [] })
