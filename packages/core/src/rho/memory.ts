export * as SessionMemory from "./memory.js"

import { open } from "#rho-memory-store"
import { ProjectID } from "@opencode/schema/project-id"
import { makeGlobalNode } from "@opencode/util/effect/app-node"
import { Global } from "@opencode/util/global"
import { Hash } from "@opencode/util/hash"
import { Context, DateTime, Effect, Layer, Schema } from "effect"
import { EnvSecret } from "../env-secret.js"
import { SessionSchema } from "../session/schema.js"
import { SessionStore } from "../session/store.js"
import type { Store } from "./memory/store.bun.js"
export type { Store }
import type { Session } from "./memory/contract.js"

export const toolNames = ["vault_search", "vault_find_sessions", "vault_read_session", "vault_recent_handoffs"] as const

export class Unavailable extends Schema.TaggedError<Unavailable>()("MemoryUnavailable", {}) {
  override get message() {
    return "Local memory is unavailable. Check the memory folder or run rho memory status."
  }
}

export const action = <A>(f: () => A) => Effect.try({ try: f, catch: () => new Unavailable() })
export const local = (data: string): Effect.Effect<Store | undefined, Unavailable> => action(() => open(data))

export const projectKey = (id: string, directory: string) =>
  id === ProjectID.global ? Hash.fast(`directory:${directory}`) : id

function revision(session: SessionSchema.Info) {
  return {
    id: session.id,
    projectKey: projectKey(session.projectID, session.location.directory),
    started: DateTime.toEpochMillis(session.time.created),
    updated: DateTime.toEpochMillis(session.time.updated),
  }
}

interface Interface {
  readonly store: Store | undefined
  readonly enabled: Effect.Effect<boolean>
  readonly index: (id: SessionSchema.ID) => Effect.Effect<void>
  readonly backfill: Effect.Effect<void>
  readonly context: (session: SessionSchema.Info) => Effect.Effect<string | undefined>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/SessionMemory") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const global = yield* Global.Service
    const sessions = yield* SessionStore.Service
    const secrets = yield* EnvSecret.Service
    const store = yield* local(global.data).pipe(
      Effect.catch(() => Effect.logWarning("Could not open the local memory index").pipe(Effect.as(undefined))),
    )
    const enabled = store ? action(store.enabled).pipe(Effect.orElseSucceed(() => false)) : Effect.succeed(false)

    const save = Effect.fn("SessionMemory.save")(
      function* (session: SessionSchema.Info) {
        if (!store || session.location.workspaceID !== undefined) return
        const row = revision(session)
        if (!(yield* action(() => store.needsIndex(row)))) return
        const messages = yield* sessions.messagesWithRefs({ sessionID: session.id, order: "asc" })
        const scrub = (yield* secrets.redactor(session.projectID)).text
        const turns = messages.flatMap((message): Session["turns"] => {
          const at = DateTime.toEpochMillis(message.time.created)
          if (message.type === "user" && message.text) return [{ at, role: "user", text: scrub(message.text) }]
          if (message.type !== "assistant") return []
          return [
            {
              at,
              role: "assistant",
              text: scrub(message.content.flatMap((part) => (part.type === "text" ? part.text : [])).join("\n")),
              tools: message.content.flatMap((part) => (part.type === "tool" ? scrub(part.name) : [])),
            },
          ]
        })
        yield* action(() =>
          store.index({
            ...row,
            project: scrub(session.location.directory),
            topic: scrub(session.title ?? ""),
            turns,
          }),
        )
      },
      Effect.catch(() => Effect.logWarning("Could not index a session in local memory")),
    )

    return Service.of({
      store,
      enabled,
      index: (id) => sessions.get(id).pipe(Effect.flatMap((session) => (session ? save(session) : Effect.void))),
      backfill: Effect.gen(function* () {
        if (!(yield* enabled)) return
        let anchor: SessionStore.ListInput["anchor"]
        while (true) {
          const batch = yield* sessions.list({ limit: 64, anchor })
          if (batch.length === 0) return
          yield* Effect.forEach(batch, save, { discard: true })
          const last = batch[batch.length - 1]
          anchor = { id: last.id, time: DateTime.toEpochMillis(last.time.updated), direction: "next" }
          yield* Effect.yieldNow
        }
      }),
      context: (session) =>
        store && session.location.workspaceID === undefined
          ? action(() => store.context(revision(session))).pipe(Effect.orElseSucceed(() => undefined))
          : Effect.undefined,
    })
  }),
)

export const node = makeGlobalNode({ service: Service, layer, deps: [Global.node, SessionStore.node, EnvSecret.node] })
