import { describe, expect } from "bun:test"
import { Context, Duration, Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { Bus } from "@openrho/core/bus"
import { Database } from "@openrho/core/database/database"
import type { FileSystem } from "@openrho/core/filesystem"
import { Job } from "@openrho/core/job"
import { Location } from "@openrho/core/location"
import { LocationActivity } from "@openrho/core/location-activity"
import { LocationServiceMap, type LocationServices } from "@openrho/core/location-services"
import { Mcp } from "@openrho/core/mcp/index"
import { MemoryShort } from "@openrho/core/memory-short"
import { Project } from "@openrho/core/project"
import { MemoryLevel } from "@openrho/core/rho/memory-level"
import { AbsolutePath } from "@openrho/core/schema"
import { Session } from "@openrho/core/session"
import { SessionExecution } from "@openrho/core/session/execution"
import { SessionStore } from "@openrho/core/session/store"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { makeLocationServiceMap } from "./fixture/location-service-map"
import { emptyMcp } from "./fixture/mcp"
import { drain } from "./lib/clock"
import { it } from "./lib/effect"
import { globalProjectNode } from "./lib/project"

const GB = 1024 ** 3
const folder = (name: string) => Location.Ref.make({ directory: AbsolutePath.make(`/${name}`) })

// Real folders, jobs and chats; the computer's memory is made up, and each folder has one made-up tool server.
// `page` names the folder whose server keeps a page open.
const setup = Effect.fn(function* (frees: {
  readonly server: number
  readonly folder: number
  readonly page?: string
}) {
  const memory = { total: 16 * GB, available: 8 * GB }
  const rested: string[] = []
  const stopped = new Set<string>()
  const locations = Layer.effect(
    LocationServiceMap.Service,
    makeLocationServiceMap(
      (ref: Location.Ref) => {
        const name = Mcp.ServerName.make(ref.directory.slice(1))
        // Only a folder's tool servers are read.
        // oxlint-disable-next-line typescript-eslint/no-unsafe-type-assertion
        return Layer.effect(
          Mcp.Service,
          Effect.gen(function* () {
            yield* Effect.addFinalizer(() => Effect.sync(() => (memory.available += frees.folder)))
            return Mcp.Service.of({
              ...emptyMcp,
              running: () =>
                Effect.sync(() => (stopped.has(name) ? [] : [{ name, usedAt: 0, needed: name === frees.page }])),
              rest: () =>
                Effect.sync(() => {
                  stopped.add(name)
                  rested.push(name)
                  memory.available += frees.server
                  return true
                }),
            })
          }),
        ).pipe(Layer.fresh) as unknown as Layer.Layer<LocationServices, FileSystem.DirectoryNotFoundError>
      },
      { idleTimeToLive: Duration.infinity },
    ),
  )
  const context = yield* Layer.build(
    AppNodeBuilder.build(
      LayerNode.group([
        Database.node,
        Bus.node,
        Job.node,
        SessionStore.node,
        Session.node,
        LocationServiceMap.node,
        LocationActivity.node,
        MemoryShort.node,
      ]),
      [
        Bus.node.replace(Bus.configured({ persist: true })),
        Project.node.replace(globalProjectNode),
        SessionExecution.node.replace(SessionExecution.noopLayer),
        LocationServiceMap.node.replace(
          makeGlobalNode({ service: LocationServiceMap.Service, layer: locations, deps: [] }),
        ),
        MemoryShort.node.replace(
          makeGlobalNode({
            service: MemoryShort.Service,
            layer: MemoryShort.layer({ read: async () => ({ ...memory }) }),
            deps: [LocationActivity.node, LocationServiceMap.node],
          }),
        ),
      ],
    ),
  )
  const map = Context.get(context, LocationServiceMap.Service)
  const open = (name: string) => map.contextEffect(folder(name)).pipe(Effect.scoped, Effect.asVoid)
  const pass = Effect.fn(function* (halfMinutes: number) {
    for (let step = 0; step < halfMinutes; step++) {
      yield* TestClock.adjust("30 seconds")
      yield* drain
    }
  })
  return {
    memory,
    rested,
    open,
    use: (name: string) => Effect.sync(() => stopped.delete(name)),
    pass,
    loaded: map.keys.pipe(Effect.map((refs) => refs.map((ref): string => ref.directory).toSorted())),
    last: Context.get(context, MemoryShort.Service).last,
    sessions: Context.get(context, Session.Service),
    jobs: Context.get(context, Job.Service),
  }
})

describe("the engine when memory is short", () => {
  it.effect("lets nothing go while there is enough", () =>
    Effect.gen(function* () {
      const env = yield* setup({ server: 0, folder: 0 })
      yield* env.open("a")
      yield* env.pass(40)
      expect(env.rested).toEqual([])
      expect(yield* env.loaded).toEqual(["/a"])
      expect(yield* env.last).toBeUndefined()
    }),
  )

  it.effect("rests the tool servers first, and leaves the folders when that is enough", () =>
    Effect.gen(function* () {
      const env = yield* setup({ server: 2 * GB, folder: 0 })
      yield* env.open("a")
      yield* env.open("b")
      yield* env.pass(20)
      env.memory.available = 1 * GB
      yield* env.pass(1)
      expect(env.rested.toSorted()).toEqual(["a", "b"])
      expect(yield* env.loaded).toEqual(["/a", "/b"])
      expect(yield* env.last).toMatchObject({ helpers: 2, available: 5 * GB })
    }),
  )

  it.effect("then lets folders go one by one until there is room, never one with work in it", () =>
    Effect.gen(function* () {
      const env = yield* setup({ server: 0, folder: 1.5 * GB })
      yield* env.open("old")
      yield* env.open("busy")
      const session = yield* env.sessions.create({ location: folder("busy") })
      yield* env.jobs.start({
        id: "sh_busy",
        type: "shell",
        background: true,
        recovery: { kind: "shell", sessionID: session.id, shellID: "sh_busy", command: "make" },
        run: Effect.never,
      })
      yield* env.pass(4)
      yield* env.open("newer")
      yield* env.pass(12)
      env.memory.available = 2 * GB
      yield* env.pass(1)
      // One was enough: 3.5 of 16 GB.
      expect(yield* env.loaded).toEqual(["/busy", "/newer"])
      expect(env.rested.toSorted()).toEqual(["newer", "old"])

      env.memory.available = 0.5 * GB
      yield* env.pass(2)
      expect(yield* env.loaded).toEqual(["/busy"])
      expect(yield* MemoryLevel.full).toBeUndefined()

      // Opened again while it is still short: it stays, or it would come and go.
      env.memory.available = 0.5 * GB
      yield* env.open("old")
      yield* env.pass(30)
      expect(yield* env.loaded).toEqual(["/busy", "/old"])
      expect(yield* MemoryLevel.full).toBeDefined()
    }),
  )

  it.effect("keeps a folder whose tool server keeps a page open", () =>
    Effect.gen(function* () {
      const env = yield* setup({ server: 0, folder: 0, page: "page" })
      yield* env.open("page")
      yield* env.open("idle")
      yield* env.pass(14)
      env.memory.available = 1 * GB
      yield* env.pass(2)
      expect(env.rested).toEqual(["idle"])
      expect(yield* env.loaded).toEqual(["/page"])
    }),
  )

  it.effect("does not stop a tool server again that was used after it was stopped", () =>
    Effect.gen(function* () {
      const env = yield* setup({ server: 0, folder: 0 })
      yield* env.open("a")
      yield* env.pass(3)
      env.memory.available = 1 * GB
      yield* env.pass(1)
      expect(env.rested).toEqual(["a"])
      yield* env.use("a")
      yield* env.pass(4)
      expect(env.rested).toEqual(["a"])
    }),
  )
})
