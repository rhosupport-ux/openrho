import { describe, expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import fs from "fs/promises"
import path from "path"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { Database } from "@openrho/core/database/database"
import { Project } from "@openrho/core/project"
import { ProjectTable } from "@openrho/core/project/sql"
import { MemoryDisk } from "@openrho/core/rho/memory-disk"
import { AbsolutePath } from "@openrho/core/schema"
import { Worktree } from "@openrho/core/worktree"
import { WorktreeTable } from "@openrho/core/worktree/sql"
import { Global } from "@openrho/util/global"
import { tmpdirScoped } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"

const database = AppNodeBuilder.build(LayerNode.group([Database.node]))

const it = testEffect(
  Layer.unwrap(
    Effect.gen(function* () {
      const root = yield* tmpdirScoped()
      const cache = path.join(root.path, "cache")
      for (const name of ["npm/one", "skills/two", "bin/ripgrep", "codemode"]) {
        yield* Effect.promise(() => fs.mkdir(path.join(cache, name), { recursive: true }))
        yield* Effect.promise(() => fs.writeFile(path.join(cache, name, "file"), "x".repeat(100)))
      }
      yield* Effect.promise(() => fs.writeFile(path.join(cache, "openrho-service-1-aa.exe"), "running"))
      return AppNodeBuilder.build(LayerNode.group([MemoryDisk.node, Global.node]), [
        Global.node.replace(
          Global.layerWith({ cache, data: path.join(root.path, "data"), home: path.join(root.path, "home") }),
        ),
      ])
    }),
  ).pipe(Layer.provideMerge(database)),
)

const there = (...parts: string[]) =>
  Effect.promise(() =>
    fs.access(path.join(...parts)).then(
      () => true,
      () => false,
    ),
  )

describe("clearing caches", () => {
  it.effect("only what is fetched again goes: packages and skills, never tools in use or saved runs", () =>
    Effect.gen(function* () {
      const memoryDisk = yield* MemoryDisk.Service
      const { cache } = yield* Global.Service
      expect((yield* memoryDisk.state()).caches).toBe(200)
      expect(yield* memoryDisk.clear({ what: "caches" })).toBe(200)
      expect(yield* there(cache, "npm", "one")).toBe(false)
      expect(yield* there(cache, "skills", "two")).toBe(false)
      expect(yield* there(cache, "bin", "ripgrep", "file")).toBe(true)
      expect(yield* there(cache, "codemode", "file")).toBe(true)
      expect(yield* there(cache, "openrho-service-1-aa.exe")).toBe(true)
    }),
  )
})

describe("the folder copies number", () => {
  it.effect("leaves out the project's own checkout, which the sweep never removes", () =>
    Effect.gen(function* () {
      const root = yield* tmpdirScoped()
      const main = path.join(root.path, "main")
      const memoryDisk = yield* MemoryDisk.Service
      const global = yield* Global.Service
      // OpenRho's own copy lies under its data folder; `theirs` is a worktree the person made elsewhere.
      const copy = path.join(global.data, "worktree", "memory-disk-test", "copy")
      const theirs = path.join(root.path, "theirs")
      yield* Effect.promise(async () => {
        await fs.mkdir(main, { recursive: true })
        await fs.mkdir(copy, { recursive: true })
        await fs.mkdir(theirs, { recursive: true })
        await fs.writeFile(path.join(theirs, "theirs.bin"), Buffer.alloc(77))
        await fs.writeFile(path.join(main, "project.bin"), Buffer.alloc(5_000_000))
        await fs.writeFile(path.join(copy, "copy.bin"), Buffer.alloc(29))
      })
      const { db } = yield* Database.Service
      const projectID = Project.ID.make("memory-disk-copies")
      yield* db
        .insert(ProjectTable)
        .values({ id: projectID, worktree: AbsolutePath.make(main), sandboxes: [], time_created: 1, time_updated: 1 })
        .run()
        .pipe(Effect.orDie)
      yield* db
        .insert(WorktreeTable)
        .values({ project_id: projectID, directory: AbsolutePath.make(main) })
        .run()
        .pipe(Effect.orDie)
      yield* db
        .insert(WorktreeTable)
        .values({
          project_id: projectID,
          directory: AbsolutePath.make(copy),
          strategy: Worktree.StrategyID.make("git"),
        })
        .run()
        .pipe(Effect.orDie)
      yield* db
        .insert(WorktreeTable)
        .values({ project_id: projectID, directory: AbsolutePath.make(theirs), strategy: Worktree.StrategyID.make("git") })
        .run()
        .pipe(Effect.orDie)
      expect(yield* memoryDisk.place("copies")).toEqual({ id: "copies", bytes: 29, unreadable: 0 })
    }),
  )

  it.effect("leaves out a copy someone opened as a project of its own", () =>
    Effect.gen(function* () {
      const root = yield* tmpdirScoped()
      const memoryDisk = yield* MemoryDisk.Service
      const global = yield* Global.Service
      const main = path.join(root.path, "main")
      const copy = path.join(global.data, "worktree", "memory-disk-test", "opened")
      yield* Effect.promise(async () => {
        await fs.mkdir(main, { recursive: true })
        await fs.mkdir(copy, { recursive: true })
        await fs.writeFile(path.join(copy, "copy.bin"), Buffer.alloc(29))
      })
      const { db } = yield* Database.Service
      const projectID = Project.ID.make("memory-disk-opened")
      const otherID = Project.ID.make("opened-the-copy")
      yield* db
        .insert(ProjectTable)
        .values({ id: projectID, worktree: AbsolutePath.make(main), sandboxes: [], time_created: 1, time_updated: 1 })
        .run()
        .pipe(Effect.orDie)
      yield* db
        .insert(ProjectTable)
        .values({ id: otherID, worktree: AbsolutePath.make(copy), sandboxes: [], time_created: 1, time_updated: 1 })
        .run()
        .pipe(Effect.orDie)
      yield* db
        .insert(WorktreeTable)
        .values({ project_id: projectID, directory: AbsolutePath.make(copy), strategy: Worktree.StrategyID.make("git") })
        .run()
        .pipe(Effect.orDie)
      yield* db
        .insert(WorktreeTable)
        .values({ project_id: otherID, directory: AbsolutePath.make(copy) })
        .run()
        .pipe(Effect.orDie)
      expect(yield* memoryDisk.place("copies")).toEqual({ id: "copies", bytes: 0, unreadable: 0 })
    }),
  )
})

describe("model folders", () => {
  it.effect("a folder that is not there is not a folder that could not be read", () =>
    Effect.gen(function* () {
      const memoryDisk = yield* MemoryDisk.Service
      expect((yield* memoryDisk.place("models")).unreadable).toBe(0)
    }),
  )
})

// Ollama keeps the models a person made here; no registry has them, so they never come back.
describe("models that do not come back", () => {
  it.effect("a model made here, or got yesterday, is not offered and is not removed", () =>
    Effect.gen(function* () {
      const real = globalThis.fetch
      const deleted: string[] = []
      globalThis.fetch = (async (input: unknown, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith("/api/delete")) deleted.push(String(init?.body))
        if (!url.endsWith("/api/tags")) return Response.json({ models: [] })
        return Response.json({
          models: [
            // `ollama create my-shop-helper -f Modelfile`: no registry has it.
            {
              name: "my-shop-helper:latest",
              size: 5e9,
              modified_at: "2026-01-01T00:00:00Z",
              details: { parent_model: "llama3:8b" },
            },
            {
              name: "qwen3:8b",
              size: 5e9,
              modified_at: new Date(Date.now() - 86_400_000).toISOString(),
              details: { parent_model: "" },
            },
          ],
        })
      }) as typeof fetch
      yield* Effect.addFinalizer(() => Effect.sync(() => void (globalThis.fetch = real)))
      const memoryDisk = yield* MemoryDisk.Service
      const offered = (yield* memoryDisk.state()).stale.map((item) => item.id)
      // What one press on Clear does with the first of them.
      yield* memoryDisk.clear({ what: "model", id: "my-shop-helper:latest" }).pipe(Effect.ignore)
      expect({ offered, deleted }).toEqual({ offered: [], deleted: [] })
    }),
  )
})

describe("models nobody used", () => {
  const model = (id: string) => ({ id, name: id, bytes: 1, runner: "ollama" as const })
  const names = (ids: string[], chats: string[]) => MemoryDisk.unused(ids.map(model), chats).map((item) => item.id)

  test("a model in use is not offered, however its name is written", () => {
    expect(names(["llama3:latest"], ["llama3"])).toEqual([])
    expect(names(["llama3:latest"], ["ollama/llama3:latest"])).toEqual([])
    expect(names(["hf.co/someone/Qwen-GGUF:Q4_K_M"], ["hf.co/someone/qwen-gguf:q4_k_m"])).toEqual([])
  })

  test("another model with the same size tag does not keep it", () => {
    expect(names(["llama3:8b", "qwen:8b"], ["qwen:8b"])).toEqual(["llama3:8b"])
  })

  test("when the chats cannot be read, nothing is offered", () => {
    expect(MemoryDisk.unused([model("llama3:8b")], undefined)).toEqual([])
  })
})
