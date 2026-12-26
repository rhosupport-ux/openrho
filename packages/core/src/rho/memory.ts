export * as SessionMemory from "./memory.js"

import { open } from "#rho-memory-store"
import { ProjectID } from "@openrho/schema/project-id"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { Global } from "@openrho/util/global"
import { Hash } from "@openrho/util/hash"
import { SessionEvent } from "@openrho/schema/session-event"
import { Context, DateTime, Effect, Layer, Schema, Scope, Semaphore, Stream } from "effect"
import { Bus } from "../bus.js"
import { EnvSecret } from "../env-secret.js"
import { RipgrepBinary } from "../ripgrep/binary.js"
import { SessionSchema } from "../session/schema.js"
import { SessionStore } from "../session/store.js"
import type { Store } from "./memory/store.bun.js"
export type { Store }
import type { Folder, Session } from "./memory/contract.js"
import { MemoryFolders } from "./memory/folders.js"
import { ownerOf, RHO } from "./talks-to.js"

export const toolNames = [
  "vault_search",
  "vault_find_sessions",
  "vault_read_session",
  "vault_recent_handoffs",
  "skill_from_repeats",
] as const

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

/** missing: not there now, a drive that is not plugged in for one. What was read before still counts. */
export type FolderState = "reading" | "ready" | "missing" | "failed"

// A folder is looked at again when memory is used and this much time has passed; the files that did not change cost nothing.
const STALE = 5 * 60_000

interface Interface {
  readonly store: Store | undefined
  readonly enabled: Effect.Effect<boolean>
  readonly index: (id: SessionSchema.ID) => Effect.Effect<void>
  readonly backfill: Effect.Effect<void>
  readonly context: (session: SessionSchema.Info) => Effect.Effect<string | undefined>
  /** Whose memory this agent has in this session: an agent of the person's own, by its id, or Rho's. */
  readonly owner: (id: SessionSchema.ID, agent: string | undefined) => Effect.Effect<string>
  readonly folders: Effect.Effect<(Folder & { state: FolderState })[], Unavailable>
  /** Adds a folder, or reads one again that is already there. */
  readonly addFolder: (path: string) => Effect.Effect<"added" | "missing" | "too_big", Unavailable>
  readonly removeFolder: (path: string) => Effect.Effect<void, Unavailable>
  /** Reads what changed in the folders. Returns at once. */
  readonly refresh: Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/SessionMemory") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const global = yield* Global.Service
    const sessions = yield* SessionStore.Service
    const secrets = yield* EnvSecret.Service
    const ripgrep = yield* RipgrepBinary.Service
    const bus = yield* Bus.Service
    const scope = yield* Scope.Scope
    const store = yield* local(global.data).pipe(
      Effect.catch(() => Effect.logWarning("Could not open the local memory index").pipe(Effect.as(undefined))),
    )
    const enabled = store ? action(store.enabled).pipe(Effect.orElseSucceed(() => false)) : Effect.succeed(false)

    /** A helper that is no agent of the person's own remembers for the one that started it. */
    const ownerIn: (session: SessionSchema.Info, agent: string | undefined) => Effect.Effect<string> =
      Effect.fnUntraced(function* (session, agent) {
        const own = ownerOf(agent, session.metadata)
        if (own !== RHO || session.parentID === undefined) return own
        const parent = yield* sessions.get(session.parentID)
        return parent ? yield* ownerIn(parent, parent.agent) : RHO
      })

    const save = Effect.fn("SessionMemory.save")(
      function* (session: SessionSchema.Info) {
        if (!store || session.location.workspaceID !== undefined) return
        const row = revision(session)
        const fresh = yield* action(() => store.needsIndex(row))
        if (!fresh && !(yield* action(() => store.needsOwners(row.id)))) return
        const messages = yield* sessions.messagesWithRefs({ sessionID: session.id, order: "asc" })
        // Everyone who answered in it was there, also when the person changed the agent half way.
        const agents = new Set(messages.flatMap((message) => (message.type === "assistant" ? [message.agent] : [])))
        const owners = yield* Effect.forEach(agents.size ? agents : [session.agent], (agent) => ownerIn(session, agent))
        if (!fresh) return yield* action(() => store.setOwners(row.id, owners))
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
            owners,
            turns,
          }),
        )
      },
      Effect.catch(() => Effect.logWarning("Could not index a session in local memory")),
    )

    const states = new Map<string, FolderState>()
    const checked = new Map<string, number>()
    const one = Semaphore.makeUnsafe(1)
    const readFolder = (store: Store, path: string) =>
      Effect.suspend(() => {
        if (states.get(path) === "reading") return Effect.void
        states.set(path, "reading")
        checked.set(path, Date.now())
        return ripgrep.filepath.pipe(
          Effect.flatMap((rg) => Effect.tryPromise(() => MemoryFolders.read(store, rg, path))),
          Effect.catchCause((cause) =>
            Effect.logWarning("Could not read a memory folder", cause).pipe(Effect.as("failed" as const)),
          ),
          Effect.flatMap((state) =>
            Effect.sync(() => {
              if (state === "stopped") states.delete(path)
              else states.set(path, state)
            }),
          ),
          one.withPermits(1),
          Effect.forkIn(scope),
          Effect.asVoid,
        )
      })
    const refresh = Effect.gen(function* () {
      if (!store || !(yield* enabled)) return
      const folders = yield* action(store.folders).pipe(Effect.orElseSucceed(() => []))
      const stale = folders.filter((folder) => Date.now() - (checked.get(folder.path) ?? 0) > STALE)
      yield* Effect.forEach(stale, (folder) => readFolder(store, folder.path), { discard: true })
    })
    const need: Effect.Effect<Store, Unavailable> = store ? Effect.succeed(store) : Effect.fail(new Unavailable())

    // A deleted chat is deleted here too.
    if (store)
      yield* bus.subscribe(SessionEvent.Deleted).pipe(
        Stream.runForEach((event) =>
          action(() => store.forgetNote("openrho:" + event.data.sessionID)).pipe(
            Effect.catch(() => Effect.logWarning("Could not forget a deleted session in local memory")),
          ),
        ),
        Effect.forkScoped({ startImmediately: true }),
      )

    return Service.of({
      store,
      refresh,
      folders: need.pipe(
        Effect.flatMap((store) => action(store.folders)),
        Effect.map((folders) =>
          folders.map((folder) => ({
            ...folder,
            state: states.get(folder.path) ?? (folder.readAt === null ? "reading" : "ready"),
          })),
        ),
      ),
      addFolder: Effect.fn("SessionMemory.addFolder")(function* (path: string) {
        const store = yield* need
        const found = yield* Effect.tryPromise({ try: () => MemoryFolders.check(path), catch: () => new Unavailable() })
        if (typeof found === "string") {
          if (found === "missing" && states.has(path)) states.set(path, "missing")
          return found
        }
        yield* action(() => store.addFolder(found))
        yield* readFolder(store, found.path)
        return "added" as const
      }),
      removeFolder: Effect.fn("SessionMemory.removeFolder")(function* (path: string) {
        const store = yield* need
        yield* action(() => store.removeFolder(path))
        states.delete(path)
        checked.delete(path)
      }),
      enabled,
      index: (id) => sessions.get(id).pipe(Effect.flatMap((session) => (session ? save(session) : Effect.void))),
      backfill: Effect.gen(function* () {
        if (!(yield* enabled)) return
        yield* refresh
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
      owner: (id, agent) =>
        sessions
          .get(id)
          .pipe(
            Effect.flatMap((session) =>
              session ? ownerIn(session, agent) : Effect.succeed(ownerOf(agent, undefined)),
            ),
          ),
      context: (session) =>
        store && session.location.workspaceID === undefined
          ? refresh.pipe(
              Effect.andThen(ownerIn(session, session.agent)),
              Effect.flatMap((owner) => action(() => store.context(revision(session), owner))),
              Effect.orElseSucceed(() => undefined),
            )
          : Effect.undefined,
    })
  }),
)

export const node = makeGlobalNode({
  service: Service,
  layer,
  deps: [Global.node, SessionStore.node, EnvSecret.node, RipgrepBinary.node, Bus.node],
})
