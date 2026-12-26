import * as RhoAccount from "../src/rho/account"
import * as RhoSession from "../src/rho/session"
import { afterEach, beforeEach, describe, expect, spyOn } from "bun:test"
import { Effect, Fiber, Layer } from "effect"
import { Agent } from "@openrho/core/agent"
import { Bus } from "@openrho/core/bus"
import { Config } from "@openrho/core/config"
import { Database } from "@openrho/core/database/database"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { Guard } from "@openrho/core/guard"
import { KV } from "@openrho/core/kv"
import { GuardPurse } from "../src/guard/purse"
import { Location } from "@openrho/core/location"
import { Permission } from "@openrho/core/permission"
import { PermissionSaved } from "@openrho/core/permission/saved"
import { PluginHooks } from "@openrho/core/plugin/hooks"
import { Project } from "@openrho/core/project"
import { ProjectTable } from "@openrho/core/project/sql"
import { AbsolutePath } from "@openrho/core/schema"
import { Session } from "@openrho/core/session"
import { SessionTable } from "@openrho/core/session/sql"
import { SessionStore } from "@openrho/core/session/store"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { location } from "./fixture/location"
import { testEffect } from "./lib/effect"

const configTest = Config.testLayer()
const it = testEffect(
  Layer.merge(
    AppNodeBuilder.build(
      LayerNode.group([
        Database.node,
        KV.node,
        Bus.node,
        SessionStore.node,
        PermissionSaved.node,
        Agent.node,
        PluginHooks.node,
        Guard.node,
        Permission.node,
      ]),
      [
        Location.node.replace(
          Layer.succeed(Location.Service, Location.Service.of(location({ directory: AbsolutePath.make("/project") }))),
        ),
        Config.node.replace(configTest),
        Guard.node.replace(Guard.configured()),
      ],
    ),
    configTest,
  ),
)

const chat = Session.ID.make("ses_big")


let left = 0
/** Each test is another account, so one test's jobs are not counted against the next one's plan. */
let people = 0
let wallet = true
let spies: { mockRestore: () => void }[] = []
beforeEach(() => {
  GuardPurse.forget()
  spies = [
    spyOn(RhoSession, "readCloudCredential").mockResolvedValue({ url: "http://cloud", token: `person-${++people}` } as never),
    spyOn(RhoAccount, "planCredits").mockImplementation(async () => ({ left, walletAfterPlan: wallet })),
    spyOn(RhoAccount, "accountCredit").mockResolvedValue({ balanceUsd: 10 }),
  ]
})
afterEach(() => spies.forEach((spy) => spy.mockRestore()))

const setup = Effect.gen(function* () {
  const { db } = yield* Database.Service
  yield* db
    .insert(ProjectTable)
    .values({ id: Project.ID.global, worktree: AbsolutePath.make("/project"), sandboxes: [] })
    .onConflictDoNothing()
    .run()
    .pipe(Effect.orDie)
  yield* db
    .insert(SessionTable)
    .values({
      id: chat,
      project_id: Project.ID.global,
      slug: chat,
      directory: AbsolutePath.make("/project"),
      title: chat,
      version: "test",
      agent: "build",
      permission: [{ action: "*", resource: "*", effect: "allow" }],
    } as never)
    .onConflictDoNothing()
    .run()
    .pipe(Effect.orDie)
  return { permission: yield* Permission.Service, guard: yield* Guard.Service, bus: yield* Bus.Service }
})

/** A big job as the engine reads one before a script runs: so many helpers on the person's account. */
const job = (helpers: number | "unknown", key: string): Permission.AssertInput => ({
  sessionID: chat,
  action: "execute",
  resources: [],
  facts: { big: { job: { helpers: { size: helpers, model: { id: "rhobear/glm-5.3-flash" } } }, key } },
})

/** What the person's answer settles to, and whether a card was shown at all. */
const answer = (
  input: Permission.AssertInput,
  reply: Permission.Reply,
  extra?: { answer?: Guard.Answer; message?: string },
) =>
  Effect.gen(function* () {
    const permission = yield* Permission.Service
    const fiber = yield* permission.assert(input).pipe(Effect.forkChild)
    yield* Effect.yieldNow
    let request = (yield* permission.list())[0]
    for (let turn = 0; !request && turn < 200; turn++) {
      yield* Effect.promise(() => new Promise((resolve) => setImmediate(resolve)))
      request = (yield* permission.list())[0]
    }
    if (!request) return { asked: false as const, exit: yield* Fiber.await(fiber) }
    yield* permission.reply({ requestID: request.id, reply, ...extra })
    return { asked: true as const, request, exit: yield* Fiber.await(fiber) }
  })


const jobOf = (size: number, key: string, price: number, also = false): Permission.AssertInput => ({
  sessionID: chat, action: "execute", resources: [],
  facts: { big: { job: { paid: { makes: "picture", size, price }, ...(also ? { also: [{ makes: "video" as const, size: 1 }] } : {}) }, key } },
})
const yes = (input: Permission.AssertInput) => answer(input, "always", { answer: { scope: "chat" } })

describe("w1 reads 229", () => {
  it.effect("A 12 for $0.60 on the plan lets 24 through and asks at 25", () => Effect.gen(function* () {
    yield* setup; left = 100000
    expect((yield* yes(jobOf(12, "a", 0.05))).asked).toBe(true)
    expect((yield* answer(jobOf(24, "b", 0.05), "once")).asked).toBe(false)
    expect((yield* answer(jobOf(25, "c", 0.05), "once")).asked).toBe(true)
  }))
  it.effect("B an 'or more' card gives no yes for 20 at $16", () => Effect.gen(function* () {
    yield* setup; left = 100000
    expect((yield* yes(jobOf(10, "a", 0.06, true))).asked).toBe(true)
    expect((yield* answer(jobOf(20, "b", 0.8), "once")).asked).toBe(true)
  }))
  it.effect("C a plan with $1 left and a $3 job is credit, and asks under Just go", () => Effect.gen(function* () {
    const { guard } = yield* setup; left = 1000
    yield* guard.choose({ choice: { mode: "go", allow: [] } })
    const first = yield* answer(jobOf(50, "a", 0.06), "once")
    expect(first.asked).toBe(true)
    expect(first.request?.metadata?.guard).toMatchObject({ findings: [{ big: { purse: "credit" } }] })
    expect((yield* answer(jobOf(50, "b", 0.06), "once")).asked).toBe(true)
  }))
  it.effect("D a chat yes on the plan stops at the job the plan no longer covers", () => Effect.gen(function* () {
    yield* setup; left = 2000
    expect((yield* yes(jobOf(12, "a", 0.05))).asked).toBe(true)
    left = 1400
    expect((yield* answer(jobOf(12, "b", 0.05), "once")).asked).toBe(false)
    left = 200
    const third = yield* answer(jobOf(12, "c", 0.05), "once")
    expect(third.asked).toBe(true)
  }))
  it.effect("E under Just go 100 helpers without a known price on a plan with one credit left, credit after the plan", () => Effect.gen(function* () {
    const { guard } = yield* setup; left = 1
    yield* guard.choose({ choice: { mode: "go", allow: [] } })
    expect((yield* answer(job(100, "a"), "once")).asked).toBe(true)
  }))
})

describe("jobs started close together are counted together", () => {
  it.effect("F five covered jobs, before the account has moved, do not pass a plan that covers two", () =>
    Effect.gen(function* () {
      yield* setup
      left = 1400
      expect((yield* yes(jobOf(12, "a", 0.05))).asked).toBe(true)
      const asked: boolean[] = []
      for (const key of ["b", "c", "d", "e"]) asked.push((yield* answer(jobOf(12, key, 0.05), "once")).asked)
      expect(asked).toEqual([false, true, true, true])
    }),
  )

  it.effect("G five of $15 under Just go on a plan with $20 left: one goes, four are asked", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      left = 20000
      yield* guard.choose({ choice: { mode: "go", allow: [] } })
      const asked: boolean[] = []
      for (const key of ["a", "b", "c", "d", "e"]) asked.push((yield* answer(jobOf(250, key, 0.06), "once")).asked)
      expect(asked).toEqual([false, true, true, true, true])
    }),
  )

  it.effect("H five of $15 at the same instant: one goes, four wait for a yes", () =>
    Effect.gen(function* () {
      const { guard, permission } = yield* setup
      left = 20000
      yield* guard.choose({ choice: { mode: "go", allow: [] } })
      const fibers = yield* Effect.forEach(["a", "b", "c", "d", "e"], (key) =>
        permission.assert(jobOf(250, key, 0.06)).pipe(Effect.forkChild),
      )
      for (let turn = 0; turn < 400; turn++) yield* Effect.promise(() => new Promise((resolve) => setImmediate(resolve)))
      expect(yield* permission.list()).toHaveLength(4)
      yield* Effect.forEach(fibers, Fiber.interrupt)
    }),
  )

  it.effect("I a No gives the job's share back to the next one", () =>
    Effect.gen(function* () {
      yield* setup
      left = 1000
      // Asked as usual and refused: nothing of the plan is taken.
      expect((yield* answer(jobOf(12, "a", 0.05), "reject")).asked).toBe(true)
      expect((yield* yes(jobOf(12, "b", 0.05))).asked).toBe(true)
      expect((yield* answer(jobOf(6, "c", 0.05), "once")).asked).toBe(false)
    }),
  )

  it.effect("J once the account has counted a job it is not taken off twice", () =>
    Effect.gen(function* () {
      yield* setup
      left = 2000
      expect((yield* yes(jobOf(12, "a", 0.05))).asked).toBe(true)
      left = 1400
      GuardPurse.forget()
      expect((yield* answer(jobOf(12, "b", 0.05), "once")).asked).toBe(false)
      expect((yield* answer(jobOf(12, "c", 0.05), "once")).asked).toBe(false)
      expect((yield* answer(jobOf(12, "d", 0.05), "once")).asked).toBe(true)
    }),
  )

  it.effect("K while helpers nobody can price are at work, the next job is asked and says the plan pays first", () =>
    Effect.gen(function* () {
      yield* setup
      left = 100000
      expect((yield* answer(job(8, "a"), "once")).asked).toBe(true)
      const next = yield* answer(jobOf(12, "b", 0.05), "once")
      expect(next.asked).toBe(true)
      if (!next.asked) return
      expect(next.request.metadata?.guard).toMatchObject({ findings: [{ big: { purse: "credit", planFirst: true } }] })
    }),
  )
})
