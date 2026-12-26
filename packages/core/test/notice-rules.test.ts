import { expect } from "bun:test"
import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { Database } from "@openrho/core/database/database"
import { GuardMemory } from "@openrho/core/guard/memory"
import { KV } from "@openrho/core/kv"
import { NoticeRules } from "@openrho/core/notice-rules"
import { PermissionSaved } from "@openrho/core/permission/saved"
import { upsertProject } from "@openrho/core/project/sql"
import { AbsolutePath } from "@openrho/schema/schema"
import { Project } from "@openrho/schema/project"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { testEffect } from "./lib/effect"

const it = testEffect(
  AppNodeBuilder.build(
    LayerNode.group([NoticeRules.node, GuardMemory.node, KV.node, PermissionSaved.node, Database.node]),
  ),
)
// A chat always has a project, and a saved yes lies with one.
const project = Effect.gen(function* () {
  yield* upsertProject((yield* Database.Service).db, { id: Project.ID.global, canonical: AbsolutePath.make("/") })
}).pipe(Effect.orDie)
const clock = (hour: number, minute = 0) => TestClock.setTime(new Date(2026, 11, 24, hour, minute).getTime())

it.effect("an agent nobody answered for is not known, and each answer holds until it is taken back", () =>
  Effect.gen(function* () {
    const rules = yield* NoticeRules.Service
    yield* project
    yield* clock(12)
    expect(yield* rules.may("build")).toBeUndefined()

    yield* rules.agent("build", "call")
    yield* rules.agent("plan", "notes")
    expect(yield* rules.may("build")).toBe("call")
    expect(yield* rules.may("plan")).toBe("notes")
    expect((yield* rules.read()).agents).toEqual([
      { agent: "build", ring: "call" },
      { agent: "plan", ring: "notes" },
    ])

    // The yes of the permission card is the same answer, whichever folder it was given in.
    const saved = yield* PermissionSaved.Service
    expect((yield* saved.list()).map((item) => [item.action, item.resource])).toEqual([["call", "build"]])
    yield* rules.agent("build", "notes")
    expect(yield* saved.list()).toEqual([])
    yield* saved.add({ projectID: Project.ID.global, action: "call", resources: ["scout"] })
    expect(yield* rules.may("scout")).toBe("call")

    yield* rules.agent("build")
    yield* rules.agent("scout")
    expect(yield* rules.may("build")).toBeUndefined()
    expect(yield* rules.may("scout")).toBeUndefined()
  }),
)

it.effect("in the quiet hours, also over midnight, a call becomes a note", () =>
  Effect.gen(function* () {
    const rules = yield* NoticeRules.Service
    yield* project
    yield* rules.agent("build", "call")
    yield* rules.quiet({ on: true, from: 22 * 60, to: 7 * 60 })

    for (const [hour, minute, may] of [
      [21, 59, "call"],
      [22, 0, "notes"],
      [3, 0, "notes"],
      [6, 59, "notes"],
      [7, 0, "call"],
    ] as const) {
      yield* clock(hour, minute)
      expect(yield* rules.may("build")).toBe(may)
    }

    // Nobody answered for this one: there is nothing to ask while it could not ring anyway.
    yield* clock(23)
    expect(yield* rules.may("scout")).toBe("notes")

    yield* rules.quiet({ on: true, from: 13 * 60, to: 14 * 60 })
    yield* clock(13, 30)
    expect(yield* rules.may("build")).toBe("notes")
    yield* clock(3)
    expect(yield* rules.may("build")).toBe("call")
  }),
)

it.effect("calls switched off leave notes, and notes switched off leave nothing", () =>
  Effect.gen(function* () {
    const rules = yield* NoticeRules.Service
    yield* project
    yield* clock(12)
    yield* rules.agent("build", "call")
    yield* rules.kind("call", { on: false })
    expect(yield* rules.may("build")).toBe("notes")
    yield* rules.kind("note", { on: false, sound: "none" })
    expect(yield* rules.may("build")).toBe("off")
    expect((yield* rules.read()).kinds).toEqual({ call: { on: false }, note: { on: false, sound: "none" } })
    yield* rules.kind("call", { on: true })
    expect(yield* rules.may("build")).toBe("call")
  }),
)

it.effect("words an agent writes into the database itself are not taken for the person's", () =>
  Effect.gen(function* () {
    const rules = yield* NoticeRules.Service
    yield* project
    const kv = yield* KV.Service
    yield* kv.set("guard:notice:agent:build", "call")
    yield* kv.set("guard:notice:agent:plan", { value: "call", seal: "made-up" })
    expect((yield* rules.read()).agents).toEqual([])
  }),
)
