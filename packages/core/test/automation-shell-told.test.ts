import { expect } from "bun:test"
import { Automation } from "@openrho/core/automation"
import { Bus } from "@openrho/core/bus"
import { Database } from "@openrho/core/database/database"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { Instance } from "@openrho/core/instance/service"
import { PersistentPty } from "@openrho/core/persistent-pty"
import { Session } from "@openrho/core/session"
import { SessionExecution } from "@openrho/core/session/execution"
import { AbsolutePath } from "@openrho/schema/schema"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { Effect, Fiber, Layer, Schedule } from "effect"
import { offlineModels } from "./fixture/models"
import { disabledPersistentPtyLayer } from "./fixture/persistent-pty"
import { tmpdirScoped } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"

const it = testEffect(
  AppNodeBuilder.build(LayerNode.group([Automation.node, Bus.node, Database.node, Instance.node, Session.node]), [
    offlineModels,
    PersistentPty.node.replace(disabledPersistentPtyLayer),
    SessionExecution.node.replace(Layer.mock(SessionExecution.Service, { wake: () => Effect.void })),
  ]),
)

const trigger = { type: "every", every: "1 hour" } as const

// Asks all the time while a command ends: "not running" may only ever come with the result of the run.
for (const way of ["get", "list"] as const)
  it.live(
    `a run that is over is never told without its result (${way})`,
    () =>
      Effect.gen(function* () {
        const directory = AbsolutePath.make((yield* tmpdirScoped()).path)
        const sessions = yield* Session.Service
        const session = yield* sessions.create({
          location: { directory },
          permissions: [{ action: "shell", resource: "*", effect: "allow" }],
        })
        const automations = yield* Automation.Service
        const torn: number[] = []
        for (let round = 0; round < 25; round++) {
          const created = yield* automations.create({
            name: "short",
            sessionID: session.id,
            trigger,
            action: { type: "shell", command: "sleep 0.1; echo slow-done" },
          })
          expect(yield* automations.runNow(created.id)).toMatchObject({ running: true })
          const told = Effect.gen(function* () {
            if (way === "get") return yield* automations.get(created.id)

            return (yield* automations.list()).find((row) => row.id === created.id)!
          })
          const ask = told.pipe(
            Effect.tap((row) =>
              Effect.sync(() => {
                if (row.running === undefined && row.lastOutput === undefined) torn.push(round)
              }),
            ),
            Effect.repeat({ until: (row) => row.running === undefined, schedule: Schedule.spaced("1 millis") }),
            Effect.timeout("10 seconds"),
          )
          yield* Effect.all(
            Array.from({ length: 8 }, () => ask),
            { concurrency: "unbounded" },
          )
          yield* automations.remove(created.id)
        }
        expect(torn).toEqual([])
      }),
    { timeout: 120_000 },
  )

// The same for a script, whose run may also hand a prompt on: the row changes only after the script has ended.
it.live(
  "a script that is over is never told without its result",
  () =>
    Effect.gen(function* () {
      const directory = AbsolutePath.make((yield* tmpdirScoped()).path)
      const sessions = yield* Session.Service
      const session = yield* sessions.create({ location: { directory } })
      const automations = yield* Automation.Service
      const seen: number[] = []
      const torn: number[] = []
      for (let round = 0; round < 25; round++) {
        const created = yield* automations.create({
          name: "short",
          sessionID: session.id,
          trigger,
          action: {
            type: "code",
            code: `let n = 0; for (let i = 0; i < 20000; i++) n += i; console.log("script-done"); return { state: n, send: { prompt: "go on" } }`,
          },
        })
        // Each one goes by what it was told itself: another's older answer may come in later.
        const ask = Effect.suspend(() => {
          let ran = false
          return automations.get(created.id).pipe(
            Effect.tap((row) =>
              Effect.sync(() => {
                if (row.running) seen.push(round)
                if (!row.running && row.lastOutput === undefined && ran) torn.push(round)
                ran ||= row.running === true
              }),
            ),
            Effect.repeat({ until: (row) => row.lastOutput !== undefined, schedule: Schedule.forever }),
            Effect.timeout("10 seconds"),
          )
        })
        const asks = yield* Effect.replicateEffect(ask, 8, { concurrency: "unbounded" }).pipe(Effect.forkChild)
        yield* automations.runNow(created.id)
        yield* Fiber.join(asks)
        yield* automations.remove(created.id)
      }
      expect(new Set(seen).size).toBeGreaterThan(5)
      expect(torn).toEqual([])
    }),
  { timeout: 120_000 },
)
