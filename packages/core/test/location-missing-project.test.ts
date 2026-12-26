import fs from "fs/promises"
import path from "path"
import { describe, expect } from "bun:test"
import { eq } from "drizzle-orm"
import { Effect, Exit, Layer } from "effect"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { Global } from "@openrho/util/global"
import { Bus } from "@openrho/core/bus"
import { Database } from "@openrho/core/database/database"
import { Location } from "@openrho/core/location"
import { LocationServiceMap } from "@openrho/core/location-services"
import { Project } from "@openrho/core/project"
import { ProjectTable } from "@openrho/core/project/sql"
import { AbsolutePath } from "@openrho/core/schema"
import { tempGlobalLayer } from "./fixture/global"
import { offlineModels } from "./fixture/models"
import { tmpdir, tmpdirScoped } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"

const group = LayerNode.group([Database.node, Bus.node, Global.node, Project.node, LocationServiceMap.node])

const it = testEffect(AppNodeBuilder.build(group, [Global.node.replace(tempGlobalLayer), offlineModels]))

/** A home that is reached through a link, as on a computer whose home lives on another disk. */
const linkedHome = Layer.unwrap(
  Effect.gen(function* () {
    const real = yield* Effect.acquireRelease(
      Effect.promise(() => tmpdir("openrho-core-linked-home-")),
      (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]()),
    )
    const home = path.join(real.path, "home")
    yield* Effect.promise(async () => {
      await fs.mkdir(path.join(real.path, "disk"))
      await fs.symlink(path.join(real.path, "disk"), home, process.platform === "win32" ? "junction" : "dir")
    })
    const at = (name: string) => path.join(real.path, name)

    return Global.layerWith({
      home,
      data: at("data"),
      cache: at("cache"),
      config: at("config"),
      state: at("state"),
      tmp: at("tmp"),
      bin: at("bin"),
      log: at("log"),
      repos: at("repos"),
    })
  }),
)
const linked = testEffect(AppNodeBuilder.build(group, [Global.node.replace(linkedHome), offlineModels]))

const load = (directory: AbsolutePath) =>
  Effect.gen(function* () {
    const locations = yield* LocationServiceMap.Service
    return yield* Location.Service.pipe(Effect.provide(locations.get(Location.Ref.make({ directory }))), Effect.scoped)
  })

describe("The folder of a chat on the Chat side", () => {
  it.live(
    "is made again when somebody tidied it away, and nothing beside it is",
    () =>
      Effect.gen(function* () {
        const global = yield* Global.Service
        const chats = path.join(global.home, "OpenRho", "Chats")
        const own = AbsolutePath.make(path.join(chats, "2026-12-24-b2bf7cf0"))

        expect(Exit.isSuccess(yield* Effect.exit(load(own)))).toBe(true)
        expect(yield* Effect.promise(() => fs.readdir(chats))).toEqual(["2026-12-24-b2bf7cf0"])
        expect(Exit.isFailure(yield* Effect.exit(load(AbsolutePath.make(path.join(own, "inside")))))).toBe(true)
        expect(Exit.isFailure(yield* Effect.exit(load(AbsolutePath.make(path.join(global.home, "work")))))).toBe(true)
      }),
    // The first location of this file starts cold.
    20_000,
  )

  it.live("is made again when it is tidied away while the chat is open", () =>
    Effect.gen(function* () {
      const global = yield* Global.Service
      const own = AbsolutePath.make(path.join(global.home, "OpenRho", "Chats", "2026-12-24-deadbeef"))

      yield* load(own)
      yield* Effect.promise(() => fs.rm(own, { recursive: true }))
      yield* load(own)

      expect((yield* Effect.promise(() => fs.stat(own))).isDirectory()).toBe(true)
    }),
  )

  linked.live(
    "keeps the project the chat was made with when the home is a link",
    () =>
      Effect.gen(function* () {
        const global = yield* Global.Service
        const projects = yield* Project.Service
        const own = AbsolutePath.make(path.join(global.home, "OpenRho", "Chats", "2026-12-24-c0ffee00"))

        const opened = yield* load(own)

        expect(opened.project.id).toBe((yield* projects.resolve(own)).id)
      }),
    20_000,
  )
})

describe("Location missing project persistence", () => {
  it.live("does not persist a project row when a local directory is missing", () =>
    Effect.gen(function* () {
      const dir = yield* tmpdirScoped()
      const missing = AbsolutePath.make(path.join(dir.path, "deleted-worktree"))
      const projects = yield* Project.Service

      expect(Exit.isFailure(yield* Effect.exit(load(missing)))).toBe(true)
      expect((yield* projects.list({ archived: true })).some((item) => item.canonical === missing)).toBe(false)

      yield* Effect.promise(() => fs.mkdir(missing))
      const resolved = yield* load(missing)
      expect(resolved.project.canonical).toBe(missing)
      expect((yield* projects.list({ archived: true })).some((item) => item.id === resolved.project.id)).toBe(true)
    }),
  )

  it.live("does not unarchive a project when its removed directory is requested", () =>
    Effect.gen(function* () {
      const dir = yield* tmpdirScoped()
      const removed = AbsolutePath.make(path.join(dir.path, "removed-project"))
      yield* Effect.promise(() => fs.mkdir(removed))
      const db = (yield* Database.Service).db
      const projects = yield* Project.Service
      const created = yield* projects.resolve(removed)

      yield* Effect.promise(() => fs.rm(removed, { recursive: true, force: true }))
      yield* db.update(ProjectTable).set({ time_archived: 1 }).where(eq(ProjectTable.id, created.id)).run()

      expect(Exit.isFailure(yield* Effect.exit(load(removed)))).toBe(true)
      const after = (yield* projects.list({ archived: true })).find((item) => item.id === created.id)
      expect(after?.time.archived).toBe(1)
    }),
  )
})
