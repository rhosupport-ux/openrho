import { describe, expect, test } from "bun:test"
import fs from "node:fs/promises"
import path from "node:path"
import { Effect, Layer } from "effect"
import { Database } from "@openrho/core/database/database"
import { GuardMemory } from "@openrho/core/guard/memory"
import { KV } from "@openrho/core/kv"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { Global } from "@openrho/util/global"
import { tmpdir, tmpdirScoped } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"

const it = testEffect(AppNodeBuilder.build(LayerNode.group([Database.node, KV.node])))

describe("what a person chose", () => {
  it.live("counts only from their own click, also when a program writes it into the database", () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      const kv = yield* KV.Service
      // One start of the engine after another, on the same database.
      const start = Layer.build(
        GuardMemory.layer.pipe(
          Layer.provide(Layer.succeed(KV.Service, kv)),
          Layer.provide(Global.layerWith({ state: path.join(tmp.path, "state") })),
        ),
      ).pipe(
        Effect.map((context) =>
          GuardMemory.Service.use((memory) => Effect.succeed(memory)).pipe(Effect.provide(context)),
        ),
        Effect.flatten,
      )
      const go = { mode: "go" }

      yield* kv.set("guard:grant:forged", { id: "x" })
      const first = yield* start
      expect(first.list("guard:")).toEqual([])
      expect(yield* kv.get("guard:grant:forged")).toBeUndefined()

      yield* first.set("guard:choice:everything", { mode: "ask", note: "b" })
      yield* first.hold("guard:choice:chat:a", go)
      yield* kv.set("guard:choice:everything", go)
      expect(first.get("guard:choice:everything")).toEqual({ mode: "ask", note: "b" })
      expect((yield* start).get("guard:choice:everything")).toBeUndefined()

      yield* first.set("guard:choice:everything", { mode: "ask", note: "b" })
      const sealed = yield* kv.get("guard:choice:everything")
      const second = yield* start
      expect(second.get("guard:choice:everything")).toEqual({ mode: "ask", note: "b" })
      expect(second.get("guard:choice:chat:a")).toBeUndefined()

      // A right seal belongs to its own entry.
      yield* kv.set("guard:choice:chat:b", sealed!)
      expect((yield* start).get("guard:choice:chat:b")).toBeUndefined()
    }),
  )
})

test("the key stays the same between starts, a broken one is made anew, and nothing else is left behind", async () => {
  await using tmp = await tmpdir()
  const folder = path.join(tmp.path, "state")
  const first = GuardMemory.secret(folder)
  expect(GuardMemory.secret(folder)).toEqual(first)

  await fs.writeFile(path.join(folder, "guard.key"), "short")
  const next = GuardMemory.secret(folder)
  expect(next.length).toBe(32)
  expect(GuardMemory.secret(folder)).toEqual(next)
  expect(await fs.readdir(folder)).toEqual(["guard.key"])
})

test("engines that start at once all use the key that stays", async () => {
  await using tmp = await tmpdir()
  const folder = path.join(tmp.path, "state")
  const code = `import { GuardMemory } from "@openrho/core/guard/memory"; console.log(GuardMemory.secret(process.argv[1]).toString("hex"))`
  const keys = await Promise.all(
    Array.from({ length: 4 }, () =>
      new Response(
        Bun.spawn([process.execPath, "-e", code, folder], { cwd: import.meta.dir, stdout: "pipe" }).stdout,
      ).text(),
    ),
  )
  expect(new Set(keys.map((key) => key.trim()))).toEqual(new Set([GuardMemory.secret(folder).toString("hex")]))
})
