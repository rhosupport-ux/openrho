export * as MemoryDisk from "./memory-disk.js"

/**
 * The Memory and disk page's numbers: this computer's memory and disk, what OpenRho's own folders take, and what can
 * be cleared safely. Nothing here names a process or a path to whoever asks: the page shows what a person can act on.
 */
import { eq } from "drizzle-orm"
import { Context, Effect, Layer } from "effect"
import { lstat, realpath } from "node:fs/promises"
import path from "node:path"
import type { MemoryDisk as MemoryDiskSchema } from "@openrho/schema/memory-disk"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { Global } from "@openrho/util/global"
import { Database } from "../database/database.js"
import { ProjectTable } from "../project/sql.js"
import { SessionTable } from "../session/sql.js"
import { WorktreeTable } from "../worktree/sql.js"
import { A_MONTH, LocalModels } from "./local-models.js"
import { OldCopies } from "./old-copies.js"
import { MemoryDiskMeasure } from "./memory-disk-measure.js"

/** A month: a model no chat used for this long is offered, when Ollama would fetch it again. */
export { A_MONTH }

export interface Interface {
  /** Both spaces, the app's own memory, the models running now, and the models left alone for a month. */
  readonly state: () => Effect.Effect<MemoryDiskSchema.State>
  /** How much one of OpenRho's own places takes. */
  readonly place: (id: MemoryDiskSchema.PlaceID) => Effect.Effect<MemoryDiskSchema.Place>
  /** What each of these processes holds, in bytes. */
  readonly processes: (pids: readonly number[]) => Effect.Effect<MemoryDiskSchema.Process[]>
  /** Clears the caches, or one model the page offers. Answers how much room that freed. */
  readonly clear: (input: MemoryDiskSchema.Clear) => Effect.Effect<number, ClearError>
}

export class ClearError extends Error {}

export class Service extends Context.Service<Service, Interface>()("@openrho/MemoryDisk") {}

/** Where Ollama and LM Studio keep what they downloaded, on each system. The ones that are not there cost nothing. */
export function modelFolders(home: string, local: string) {
  return [
    path.join(home, ".ollama", "models"),
    path.join(home, ".lmstudio", "models"),
    path.join(local, "LM-Studio", "models"),
    path.join(local, "Programs", "LM Studio", "models"),
  ]
}

/**
 * What in the cache folder is fetched again by itself: installed packages and fetched skills. The rest stays: `bin` holds
 * tools the running app has already found there, `codemode` saved runs, and on Windows the service's own program.
 */
const FETCHED_AGAIN = ["npm", "skills"]

/** A model's name the way a chat's choice and its runner's list can be compared. */
const named = (value: string) => value.toLowerCase().replace(/^ollama\//, "").replace(/:latest$/, "")

/** The models no recent chat used. `chats` is what they used; when that cannot be read, none is offered. */
export function unused(models: readonly MemoryDiskSchema.Model[], chats: readonly string[] | undefined) {
  if (!chats) return []
  const used = new Set(chats.map(named))
  return models.filter((model) => !used.has(named(model.id)))
}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const global = yield* Global.Service
    const database = yield* Database.Service
    const db = database.db
    const local = process.env.LOCALAPPDATA ?? path.join(global.home, "AppData", "Local")

    /** The models a chat used in the last month; nothing when the chats cannot be read. */
    const used = Effect.fnUntraced(function* () {
      const since = Date.now() - A_MONTH
      const rows = yield* db
        .select({ model: SessionTable.model, updated: SessionTable.time_updated })
        .from(SessionTable)
        .all()
        .pipe(Effect.orElseSucceed(() => undefined))

      return rows?.flatMap((row) => (row.model?.id && row.updated >= since ? [row.model.id] : []))
    })

    /** What could be cleared from the cache, or clears it: the folders that are fetched again, nothing else. */
    const caches = (act: (target: string) => Promise<{ readonly bytes: number }>) =>
      Effect.promise(async () => {
        let bytes = 0
        for (const name of FETCHED_AGAIN) {
          const target = path.join(global.cache, name)
          // A link put in its place points at somebody's own folder.
          if ((await lstat(target).catch(() => undefined))?.isDirectory()) bytes += (await act(target)).bytes
        }
        return bytes
      })

    /** What every folder copy takes together: the rows the sweep may remove, never a project's own checkout. */
    const copies = Effect.fnUntraced(function* () {
      const rows = yield* db
        .select({ directory: WorktreeTable.directory, strategy: WorktreeTable.strategy })
        .from(WorktreeTable)
        .innerJoin(ProjectTable, eq(WorktreeTable.project_id, ProjectTable.id))
        .all()
        .pipe(Effect.orElseSucceed(() => []))
      const projects = yield* db
        .select({ worktree: ProjectTable.worktree })
        .from(ProjectTable)
        .all()
        .pipe(Effect.orElseSucceed(() => []))
      const made = yield* Effect.promise(() => OldCopies.madeByOpenRho(global.data))
      // The sweep skips the same ones: no strategy, any project's own folder, a worktree the person made. A folder
      // opened through another name of it is the same folder.
      const projectFolders = new Set(
        yield* Effect.promise(() =>
          Promise.all(projects.map((project) => realpath(project.worktree).catch(() => path.resolve(project.worktree)))),
        ),
      )
      let bytes = 0
      let unreadable = 0
      for (const row of rows) {
        if (!row.strategy) continue
        if (!made(row.directory)) continue
        const directory = yield* Effect.promise(() => realpath(row.directory).catch(() => path.resolve(row.directory)))
        if (projectFolders.has(directory)) continue
        const measured = yield* Effect.promise(() => MemoryDiskMeasure.size(row.directory))
        bytes += measured.bytes
        unreadable += measured.unreadable
      }
      return { bytes, unreadable }
    })

    const place = Effect.fn("MemoryDisk.place")(function* (id: MemoryDiskSchema.PlaceID) {
      if (id === "copies") return { id, ...(yield* copies()) }
      if (id === "downloads") return { id, ...(yield* Effect.promise(() => MemoryDiskMeasure.size(global.cache))) }
      if (id === "logs") return { id, ...(yield* Effect.promise(() => MemoryDiskMeasure.size(global.log))) }
      let bytes = 0
      let unreadable = 0
      for (const folder of modelFolders(global.home, local)) {
        // A guessed folder that is not there takes nothing; one that is there and cannot be read is still reported.
        const there = yield* Effect.promise(() =>
          lstat(folder).then(
            () => true,
            (error: NodeJS.ErrnoException) => error.code !== "ENOENT",
          ),
        )
        if (!there) continue
        const measured = yield* Effect.promise(() => MemoryDiskMeasure.size(folder))
        bytes += measured.bytes
        unreadable += measured.unreadable
      }
      return { id, bytes, unreadable }
    })

    const state = Effect.fn("MemoryDisk.state")(function* () {
      const space = yield* Effect.promise(() => MemoryDiskMeasure.memory())
      const disk = (yield* Effect.promise(() => MemoryDiskMeasure.disk(global.data))) ?? { total: 0, free: 0 }
      const downloaded = yield* Effect.promise(() => LocalModels.downloaded())
      const chats = yield* used()
      return {
        memory: space,
        disk,
        app: yield* Effect.sync(() => process.memoryUsage().rss),
        loaded: yield* Effect.promise(() => LocalModels.loaded()),
        stale: unused(downloaded, chats),
        caches: yield* caches(MemoryDiskMeasure.size),
      }
    })

    return Service.of({
      state,
      place,
      processes: (pids) => Effect.promise(() => MemoryDiskMeasure.processBytes(pids)),
      clear: Effect.fn("MemoryDisk.clear")(function* (input) {
        if (input.what === "caches") return yield* caches(MemoryDiskMeasure.clear)
        const id = input.id
        if (!id) return yield* Effect.fail(new ClearError("Which model?"))
        const models = yield* Effect.promise(() => LocalModels.downloaded())
        const model = unused(models, yield* used()).find((item) => item.id === id)
        if (!model) return yield* Effect.fail(new ClearError("That model is not one the page offers to clear any more."))
        if (model.runner !== "ollama")
          return yield* Effect.fail(new ClearError("Only Ollama can take a model away by itself. Do it in LM Studio."))
        yield* Effect.tryPromise({
          try: () => LocalModels.forget(id),
          catch: (error) => new ClearError(error instanceof Error ? error.message : String(error)),
        })
        return model.bytes
      }),
    })
  }),
)

export const node = makeGlobalNode({
  service: Service,
  layer,
  deps: [Database.node, Global.node],
})
