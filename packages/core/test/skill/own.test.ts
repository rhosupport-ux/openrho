import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { Effect, Layer } from "effect"
import { SkillOwn } from "@openrho/core/skill/own"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { FSUtil } from "@openrho/util/fs-util"
import { Global } from "@openrho/util/global"
import { tmpdir } from "../fixture/tmpdir"
import { it } from "../lib/effect"

// A stand-in for a default macOS or Windows disk: a lookup finds an entry that differs only by case.
const caseInsensitive = Layer.effect(
  FSUtil.Service,
  Effect.gen(function* () {
    const real = yield* FSUtil.Service
    const resolve = (input: string) =>
      Effect.gen(function* () {
        const absolute = path.resolve(input)
        const parsed = path.parse(absolute)
        let current = parsed.root
        for (const segment of absolute.slice(parsed.root.length).split(path.sep).filter(Boolean)) {
          const entries = yield* real.readDirectory(current).pipe(Effect.orElseSucceed(() => [] as string[]))
          current = path.join(current, entries.find((name) => name.toLowerCase() === segment.toLowerCase()) ?? segment)
        }
        return current
      })
    return FSUtil.Service.of({
      ...real,
      readDirectory: (directory) => Effect.flatMap(resolve(directory), (found) => real.readDirectory(found)),
      readFileStringSafe: (file) => Effect.flatMap(resolve(file), (found) => real.readFileStringSafe(found)),
      writeWithDirs: (file, content, mode) =>
        Effect.flatMap(resolve(file), (found) => real.writeWithDirs(found, content, mode)),
    })
  }),
).pipe(Layer.provide(LayerNode.compile(FSUtil.node)))

const temp = Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-skill-own-"))).pipe(
  Effect.map((dir) => dir.path),
)

const layer = (root: string) =>
  Layer.merge(caseInsensitive, Global.layerWith({ config: path.join(root, "config"), data: path.join(root, "data") }))

it.live("counts a folder that differs only by case as taken", () =>
  Effect.sync(() => {
    expect(SkillOwn.free("run-the-tests", new Set(["Run-The-Tests"]))).toBe("run-the-tests-2")
  }),
)

it.live("writes beside a renamed skill in a folder that differs only by case", () =>
  Effect.gen(function* () {
    const root = yield* temp
    const folder = path.join(root, "config", "skills", "Run-The-Tests-Before-You-Push")
    yield* Effect.promise(async () => {
      await fs.mkdir(folder, { recursive: true })
      await fs.writeFile(path.join(folder, "SKILL.md"), '---\nname: "Ship with tests"\n---\n\nOld.\n')
    })
    const { found, added } = yield* Effect.gen(function* () {
      const found = yield* SkillOwn.has("Run the tests before you push")
      // The tool writes only when has says no; this is the write that must not land in the other folder.
      const added = found ? undefined : yield* SkillOwn.add({ name: "Run the tests before you push", text: "New." })
      return { found, added }
    }).pipe(Effect.provide(layer(root)))
    expect(found).toBe(false)
    expect(String(added)).toBe("run-the-tests-before-you-push-2")
    expect(yield* Effect.promise(() => fs.readFile(path.join(folder, "SKILL.md"), "utf8"))).toContain("Ship with tests")
    expect(yield* Effect.promise(() => fs.readdir(path.join(root, "config", "skills")))).toHaveLength(2)
    expect(
      yield* Effect.promise(() =>
        fs.readFile(path.join(root, "config", "skills", "run-the-tests-before-you-push-2", "SKILL.md"), "utf8"),
      ),
    ).toContain("New.")
  }),
)
