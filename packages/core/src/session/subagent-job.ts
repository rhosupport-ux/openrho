export * as SubagentJob from "./subagent-job.js"

import { Context, Effect, Layer } from "effect"
import { Node } from "@openrho/util/effect/app-node"
import type { LayerNode } from "@openrho/util/effect/layer-node"
import { Database } from "../database/database.js"
import { Job } from "../job.js"
import { SessionExecution } from "./execution.js"
import { SessionInbox } from "./inbox.js"
import { QuietHelper } from "./quiet-helper.js"

type Recovery = Extract<Job.Recovery, { kind: "subagent" }>

export interface Interface {
  readonly start: (recovery: Recovery) => Effect.Effect<Job.Info>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/SubagentJob") {}

export function start(
  jobs: Job.Interface,
  execution: SessionExecution.Interface,
  recovery: Recovery,
  options?: {
    readonly notificationID?: Job.Background["notificationID"]
    /** Restart recovery continues the child's interrupted turn. */
    readonly continued?: boolean
    /** Runs beside the child and never ends by itself (`QuietHelper.watch`). */
    readonly watch?: Effect.Effect<never>
  },
) {
  const id = recovery.childSessionID
  return jobs.start({
    id,
    type: "subagent",
    title: recovery.description,
    metadata: options?.notificationID === undefined ? {} : undefined,
    recovery,
    notificationID: options?.notificationID,
    background: true,
    run: Effect.raceFirst(execution.resume(id, { continued: options?.continued }), options?.watch ?? Effect.never).pipe(
      // Only an explicit caller cancel releases the child's claim. A server shutdown
      // interrupts this job but must leave the child resumable on the next start.
      Effect.onInterrupt(() =>
        jobs.isCancelled(id).pipe(Effect.flatMap((cancelled) => (cancelled ? execution.interrupt(id) : Effect.void))),
      ),
      Effect.as(""),
    ),
  })
}

const make = Effect.gen(function* () {
  const execution = yield* SessionExecution.Service
  const jobs = yield* Job.Service
  const inbox = yield* SessionInbox.Service
  const db = (yield* Database.Service).db
  // Jobs outlive the plugin that launched them. Fork with the global context too, rather
  // than retaining the caller's location.
  const context = yield* Effect.context<never>()

  return Service.of({
    start: (recovery) =>
      start(jobs, execution, recovery, { watch: QuietHelper.watch({ db, inbox, execution }, recovery) }).pipe(
        Effect.setContext(context),
      ),
  })
})

export const layer = Layer.effect(Service, make)

export const node: LayerNode.Provider<Service, never, typeof Node.tags.values.global> = Node.makeGlobalNode({
  service: Service,
  layer,
  deps: [SessionExecution.node, Job.node, SessionInbox.node, Database.node],
})
