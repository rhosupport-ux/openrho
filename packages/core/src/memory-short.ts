export * as MemoryShort from "./memory-short.js"

/**
 * When this computer runs short of memory, the engine lets go of what nobody uses: first tool servers that rest until
 * their next use, then folders nobody works in, each with its file watcher, servers and caches. Everything comes back
 * by itself. Running work, a command in the background, an open terminal and a page a tool server keeps open are never
 * touched. While almost nothing is left, no timer and no helper agent starts (rho/memory-level.ts), but whatever the
 * person asks for does.
 */
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { Clock, Context, Duration, Effect, Layer, Option } from "effect"
import { LocationActivity } from "./location-activity.js"
import { LocationServiceMap } from "./location-service-map.js"
import { Mcp } from "./mcp/index.js"
import { MachineMemory } from "./rho/machine-memory.js"
import { MemoryLevel } from "./rho/memory-level.js"

export type LetGo = {
  /** When, in milliseconds since the Unix epoch. */
  readonly at: number
  /** How many tool servers and folders. */
  readonly helpers: number
  /** What was left in bytes once they had gone. */
  readonly available: number
}

export interface Interface {
  /** The last time something was let go. */
  readonly last: Effect.Effect<LetGo | undefined>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/MemoryShort") {}

type Going = MemoryLevel.Candidate & { readonly go: Effect.Effect<boolean> }

export function layer(
  options: { readonly read?: () => Promise<MemoryLevel.Memory>; readonly every?: Duration.Input } = {},
) {
  return Layer.effect(
    Service,
    Effect.gen(function* () {
      const locations = yield* LocationServiceMap.Service
      const activity = yield* LocationActivity.Service
      const read =
        options.read ?? (async () => ({ total: MachineMemory.total(), available: await MachineMemory.available() }))
      let last: LetGo | undefined
      // Servers stopped here once already: one that runs again was wanted, and would only go round in circles.
      const rested = new Set<string>()

      const look = Effect.gen(function* () {
        const memory = yield* Effect.promise(read)
        MemoryLevel.note({ ...memory, at: yield* Clock.currentTimeMillis })
        return memory
      })
      yield* Effect.addFinalizer(() => Effect.sync(() => MemoryLevel.note(undefined)))

      // Each folder with the tool servers that run in it.
      const candidates = Effect.fnUntraced(function* (folder: LocationActivity.Folder) {
        const now = yield* Clock.currentTimeMillis
        const services = (yield* locations.cachedContexts(folder.ref)).flatMap((context) =>
          Option.toArray(Context.getOption(context, Mcp.Service)),
        )
        const servers = (yield* Effect.forEach(services, (mcp) =>
          mcp.running().pipe(Effect.map((running) => running.map((server) => ({ ...server, mcp })))),
        )).flat()
        const own: Going = {
          kind: "folder",
          unused: now - folder.touchedAt,
          // A folder takes its servers with it, so it stays while one of them has to.
          needed: folder.needed || servers.some((server) => server.needed),
          back: folder.back,
          go: activity.letGo(folder.ref),
        }
        return [
          ...servers.map((server): Going => {
            const id = `${folder.ref.directory}\0${folder.ref.workspaceID ?? ""}\0${server.name}`
            return {
              kind: "server",
              unused: now - server.usedAt,
              // A chat at work may only be thinking before it calls again; the usual ten idle minutes count there.
              needed: server.needed || folder.needed,
              back: rested.has(id),
              go: server.mcp.rest(server.name).pipe(Effect.tap(() => Effect.sync(() => rested.add(id)))),
            }
          }),
          own,
        ]
      }, Effect.scoped)

      const check = Effect.gen(function* () {
        const before = yield* look
        if (MemoryLevel.level(before) === "enough") return
        const chosen = MemoryLevel.choose(before, (yield* Effect.forEach(yield* activity.folders, candidates)).flat())
        const gone = yield* Effect.forEach(
          chosen.filter((item) => item.kind === "server"),
          (item) => item.go,
        )
        // Folders cost time to open again, so they go one by one, and only while it is still short.
        let helpers = gone.filter(Boolean).length
        let memory = helpers > 0 ? yield* look : before
        for (const item of chosen.filter((item) => item.kind === "folder")) {
          if (MemoryLevel.level(memory) === "enough") break
          if (!(yield* item.go)) continue
          helpers++
          memory = yield* look
        }
        if (helpers === 0) return
        // The engine is also built for Node, which has no Bun to ask.
        if (typeof Bun !== "undefined") Bun.gc(true)
        const after = yield* look
        last = { at: yield* Clock.currentTimeMillis, helpers, available: Math.max(0, Math.round(after.available)) }
        yield* Effect.logInfo("let go of what nobody uses", { helpers, available: last.available })
      })

      // With no folder open there is nothing to let go of, and nothing at work.
      yield* Effect.gen(function* () {
        while (true) {
          yield* Effect.sleep(options.every ?? "30 seconds")
          if ((yield* locations.keys).length === 0) continue
          yield* check.pipe(Effect.catchCause((cause) => Effect.logWarning("could not free memory", { cause })))
        }
      }).pipe(Effect.forkScoped({ startImmediately: true }))

      return Service.of({ last: Effect.sync(() => last) })
    }),
  )
}

export const node = makeGlobalNode({
  service: Service,
  layer: layer(),
  deps: [LocationActivity.node, LocationServiceMap.node],
})
