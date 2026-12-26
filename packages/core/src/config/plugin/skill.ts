export * as ConfigSkillPlugin from "./skill.js"

import { define } from "@openrho/plugin/effect/plugin"
import type { Entry } from "@openrho/schema/config"
import { FSUtil } from "@openrho/util/fs-util"
import { Global } from "@openrho/util/global"
import path from "path"
import { isDeepStrictEqual } from "node:util"
import { Clock, Duration, Effect, FiberMap, Option, PubSub, Semaphore, Stream } from "effect"
import { Config } from "../../config.js"
import { Watcher } from "../../filesystem/watcher.js"
import { Location } from "../../location.js"
import { AbsolutePath } from "../../schema.js"
import { Skill } from "../../skill.js"
import { SkillDiscovery } from "../../skill/discovery.js"
import { SkillFile } from "./skill-file.js"
import { SkillScan } from "./skill-scan.js"

type Source = Skill.DirectorySource | Skill.UrlSource

/** A burst of changes ends after this much quiet, and is loaded anyway once it has gone on for `BURST_LIMIT`. */
const QUIET = Duration.seconds(1)
const BURST_LIMIT = Duration.seconds(10)

/**
 * Watches skill sources and gathers bursts of file changes into one serialized rescan.
 * The skill plugin and the `.claude`/`.agents` compatibility plugin each own one pipeline.
 *
 * A watch lives on through rescans. Starting it again for every changed file kept both this service and the window
 * busy for as long as a sync rewrote someone's skills.
 */
const sourceWatches = Effect.fnUntraced(function* () {
  const watcher = yield* Watcher.Service
  const fs = yield* FSUtil.Service
  const watches = yield* FiberMap.make<string>()
  const changes = yield* PubSub.sliding<string>(1)
  const lock = Semaphore.makeUnsafe(1)
  const wanted = new Set<string>()
  const key = (type: "file" | "directory", target: string) => `${type}:${path.resolve(target)}`
  // Which folder on the disk each watch started on. A folder that was replaced takes its watch with it.
  const folders = new Map<string, string>()

  const folder = (target: string, type: "file" | "directory") =>
    fs.stat(type === "directory" ? target : path.dirname(target)).pipe(
      Effect.map((info) => `${Option.getOrUndefined(info.ino)}:${Option.getOrUndefined(info.birthtime)?.getTime()}`),
      Effect.orElseSucceed(() => ""),
    )

  const watch = Effect.fn("ConfigSkillPlugin.watch")(function* (target: string, type: "file" | "directory") {
    const resolved = path.resolve(target)
    const id = key(type, resolved)
    const now = yield* folder(resolved, type)
    wanted.add(id)
    if (folders.get(id) !== now) yield* FiberMap.remove(watches, id)
    if (yield* FiberMap.has(watches, id)) return
    folders.set(id, now)
    const updates = yield* watcher.subscribe(
      type === "directory" ? { path: resolved, type, ignore: SkillScan.ignore } : { path: resolved, type },
    )
    yield* FiberMap.run(
      watches,
      id,
      updates.pipe(Stream.runForEach((update) => PubSub.publish(changes, update.path).pipe(Effect.asVoid))),
      { onlyIfMissing: true, startImmediately: true },
    )
  })

  return {
    watch,
    /** Drops a watch for a target that disappeared, so its re-creation is watched again. */
    forget: (type: "file" | "directory", target: string) => FiberMap.remove(watches, key(type, target)),
    /** Runs one rescan, then drops the watches it did not ask for again. */
    renew: <A, E, R>(rescan: Effect.Effect<A, E, R>) =>
      Effect.sync(() => wanted.clear()).pipe(
        Effect.andThen(rescan),
        Effect.tap(() =>
          Effect.forEach(
            [...folders.keys()].filter((id) => !wanted.has(id)),
            (id) => Effect.sync(() => folders.delete(id)).pipe(Effect.andThen(FiberMap.remove(watches, id))),
            { discard: true },
          ),
        ),
      ),
    /** Feeds one change into the rescan pipeline. */
    publish: (file: string) => PubSub.publish(changes, file).pipe(Effect.asVoid),
    /** Serializes rescans so two config updates cannot interleave their watch sets. */
    serialized: <A, E, R>(effect: Effect.Effect<A, E, R>) => lock.withPermit(effect),
    /**
     * Runs `rescan` once per burst. A change that arrives during a rescan waits in the subscription, so it starts the
     * next burst.
     */
    rescan: <R>(rescan: (file: string) => Effect.Effect<void, never, R>) =>
      PubSub.subscribe(changes).pipe(
        Effect.flatMap((updates) =>
          Effect.gen(function* () {
            let file = yield* PubSub.take(updates)
            const started = yield* Clock.currentTimeMillis
            while ((yield* Clock.currentTimeMillis) - started < Duration.toMillis(BURST_LIMIT)) {
              const next = yield* PubSub.take(updates).pipe(Effect.timeoutOption(QUIET))
              if (Option.isNone(next)) break
              file = next.value
            }
            yield* rescan(file)
          }).pipe(Effect.forever, Effect.forkScoped({ startImmediately: true })),
        ),
      ),
  }
})

export const Plugin = define({
  id: "openrho.config.skill",
  effect: Effect.fn(function* (ctx) {
    const config = yield* Config.Service
    const discovery = yield* SkillDiscovery.Service
    const fs = yield* FSUtil.Service
    const global = yield* Global.Service
    const location = yield* Location.Service
    const loaded: { sources: Source[]; skills: Skill.Info[]; complete: boolean } = {
      sources: [],
      skills: [],
      complete: false,
    }
    const sources = yield* sourceWatches()

    function firstMissing(target: string): Effect.Effect<string | undefined> {
      const parent = path.dirname(target)
      if (parent === target) return Effect.undefined
      return fs.isDir(parent).pipe(Effect.flatMap((exists) => (exists ? Effect.succeed(target) : firstMissing(parent))))
    }

    const watchDirectory: (directory: string) => Effect.Effect<string[]> = Effect.fn(
      "ConfigSkillPlugin.watchDirectory",
    )(function* (directory: string) {
      const target = path.resolve(directory)
      const resolved = yield* fs.realPath(directory).pipe(Effect.orElseSucceed(() => undefined))
      if (resolved) {
        yield* sources.watch(resolved, "directory")
        if (resolved !== target) yield* sources.watch(target, "file")
        return resolved === target ? [target] : [target, resolved]
      }
      const missing = yield* firstMissing(target)
      if (missing) yield* sources.watch(missing, "file")
      if (
        yield* fs.realPath(directory).pipe(
          Effect.as(true),
          Effect.orElseSucceed(() => false),
        )
      ) {
        if (missing) yield* sources.forget("file", missing)
        return yield* watchDirectory(directory)
      }
      return [target]
    })

    function resolve(entries: Entry[]) {
      const result: Source[] = []
      const add = (source: Source) => {
        if (result.some((item) => Skill.Source.equals(item, source))) return
        result.push(source)
      }
      const directories = entries.flatMap((entry) => (entry.type === "directory" ? [entry.path] : []))
      const items = entries.flatMap((entry) => (entry.type === "document" ? (entry.info.skills ?? []) : []))
      for (const directory of directories) {
        add(Skill.DirectorySource.make({ type: "directory", path: AbsolutePath.make(path.join(directory, "skill")) }))
        add(Skill.DirectorySource.make({ type: "directory", path: AbsolutePath.make(path.join(directory, "skills")) }))
      }
      for (const item of items) {
        if (URL.canParse(item) && /^(https?:)$/.test(new URL(item).protocol)) {
          add(Skill.UrlSource.make({ type: "url", url: item }))
          continue
        }
        const expanded = item.startsWith("~/") ? path.join(global.home, item.slice(2)) : item
        add(
          Skill.DirectorySource.make({
            type: "directory",
            path: AbsolutePath.make(path.isAbsolute(expanded) ? expanded : path.join(location.directory, expanded)),
          }),
        )
      }
      return result
    }

    const load = Effect.fn("ConfigSkillPlugin.load")(function* (source: Source) {
      const directories =
        source.type === "directory"
          ? [source.path]
          : yield* discovery.pull(source.url).pipe(
              Effect.catchCause((cause) =>
                Effect.logWarning("failed to load skill source", {
                  source: Skill.Source.key(source),
                  cause,
                }).pipe(Effect.as([] as AbsolutePath[])),
              ),
            )
      // A failed pull yields no directories, the same as an empty index.
      if (source.type === "url" && directories.length === 0) loaded.complete = false
      const roots = (yield* Effect.forEach(directories, watchDirectory)).flat()
      const skills: Skill.Info[] = []
      for (const directory of directories) {
        for (const filepath of yield* SkillScan.scan(directory)) {
          const resolved = yield* fs.realPath(filepath).pipe(Effect.orElseSucceed(() => filepath))
          if (!roots.some((root) => FSUtil.contains(root, resolved))) yield* sources.watch(resolved, "file")
          const content = yield* fs.readFileStringSafe(filepath).pipe(Effect.orElseSucceed(() => undefined))
          if (!content) continue
          const parsed = SkillFile.parse(directory, filepath, content)
          if (parsed._tag === "Skipped") {
            yield* Effect.logDebug("skill file skipped", {
              filepath,
              reason: parsed.reason,
              ...(parsed.reason === "frontmatter" ? { issue: parsed.issue } : {}),
            })
            continue
          }
          skills.push(parsed.skill)
        }
      }
      yield* Effect.logDebug("skill source loaded", {
        source: Skill.Source.key(source),
        type: source.type,
        directories,
        skills: skills.map((skill) => skill.id),
      })
      return skills
    })

    const refresh = Effect.fn("ConfigSkillPlugin.refresh")(
      function* (file?: string) {
        // Without a changed file the rescan comes from config. The same sources are already loaded and
        // watched, so skip it unless the last rescan left a remote source unloaded.
        if (!file) {
          const next = resolve(yield* config.entries())
          if (loaded.complete && isDeepStrictEqual(loaded.sources, next)) return false
          loaded.sources = next
        }
        loaded.complete = true
        const skills = new Map<Skill.ID, Skill.Info>()
        const current = loaded.sources
        yield* sources.renew(
          Effect.gen(function* () {
            for (const source of current) {
              for (const skill of yield* load(source)) skills.set(skill.id, skill)
            }
          }),
        )
        const next = Array.from(skills.values())
        // Files written again with what they held already change nothing for anybody.
        if (file && isDeepStrictEqual(loaded.skills, next)) return false
        loaded.skills = next
        if (file) {
          yield* Effect.logInfo("skills rescanned", {
            file,
            sources: current.map(Skill.Source.key),
            skills: loaded.skills.map((skill) => skill.id),
          })
        }
        return true
      },
      (effect, ..._args: [file?: string]) => sources.serialized(effect),
    )

    // Editor saves arrive as bursts of watcher events; settle before rescanning once.
    yield* sources.rescan((file) =>
      refresh(file).pipe(Effect.flatMap((changed) => (changed ? ctx.skill.reload() : Effect.void))),
    )
    // Subscribe before the first config read so an update in between still triggers a rescan.
    yield* ctx.event.subscribe({ types: ["config.updated"] }).pipe(
      Stream.runForEach(() =>
        refresh().pipe(Effect.flatMap((rescanned) => (rescanned ? ctx.skill.reload() : Effect.void))),
      ),
      Effect.forkScoped({ startImmediately: true }),
    )
    yield* refresh()
    yield* ctx.skill.transform((editor) => {
      for (const skill of loaded.skills) editor.add(skill)
    })
  }),
})

/** Loads `.claude` and `.agents` skills through the same pipeline, filtered to the compatibility roots. */
export const CompatibilityPlugin = define({
  id: "openrho.config.compatibility",
  effect: Effect.fn(function* (ctx) {
    const config = yield* Config.Service
    const fs = yield* FSUtil.Service
    const sources = yield* sourceWatches()
    const skills: Skill.Info[] = []
    const compatibility = () =>
      config.compatibility ? config.compatibility() : Effect.succeed({ claude: [], agents: [] })

    const refresh = Effect.fn("ConfigCompatibilityPlugin.refresh")(
      function* () {
        const roots = yield* compatibility()
        const directories = [...roots.claude, ...roots.agents].map((root) => path.join(root, "skills"))
        const loaded = new Map<Skill.ID, Skill.Info>()
        yield* sources.renew(
          Effect.gen(function* () {
            for (const directory of directories) {
              const resolved = yield* fs.realPath(directory).pipe(Effect.orElseSucceed(() => undefined))
              if (!resolved) continue
              yield* sources.watch(resolved, "directory")
              for (const filepath of yield* SkillScan.scan(resolved)) {
                const content = yield* fs.readFileStringSafe(filepath).pipe(Effect.orElseSucceed(() => undefined))
                if (!content) continue
                const parsed = SkillFile.parse(resolved, filepath, content)
                if (parsed._tag === "Parsed") loaded.set(parsed.skill.id, parsed.skill)
              }
            }
          }),
        )
        const next = [...loaded.values()]
        if (isDeepStrictEqual(skills, next)) return false
        skills.splice(0, skills.length, ...next)
        return true
      },
      (effect) => sources.serialized(effect),
    )

    yield* sources.rescan(() =>
      refresh().pipe(Effect.flatMap((changed) => (changed ? ctx.skill.reload() : Effect.void))),
    )
    yield* config.changes().pipe(
      Stream.filterEffect((update) =>
        Effect.map(compatibility(), (roots) => isCompatibilitySource(roots, update.path)),
      ),
      Stream.runForEach((update) => sources.publish(update.path)),
      Effect.forkScoped({ startImmediately: true }),
    )
    yield* refresh()
    yield* ctx.skill.transform((editor) => {
      for (const skill of skills) editor.add(skill)
    })
  }),
})

const sourceDirectories = [".claude", ".agents"] as const

function isCompatibilitySource(
  roots: { readonly claude: readonly string[]; readonly agents: readonly string[] },
  file: string,
) {
  return (
    sourceDirectories.some((name) => path.basename(file) === name) ||
    [...roots.claude, ...roots.agents].some((root) => FSUtil.contains(root, file))
  )
}
