import { describe, expect } from "bun:test"
import { Agent } from "@openrho/core/agent"
import { Bus } from "@openrho/core/bus"
import { Database } from "@openrho/core/database/database"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { Location } from "@openrho/core/location"
import { Model } from "@openrho/core/model"
import { Provider } from "@openrho/core/provider"
import { AbsolutePath } from "@openrho/core/schema"
import { Session } from "@openrho/core/session"
import { SessionEvent } from "@openrho/core/session/event"
import { SessionExecution } from "@openrho/core/session/execution"
import type { SessionInbox } from "@openrho/core/session/inbox"
import { SessionMessage } from "@openrho/core/session/message"
import { QUIET_MINUTES, QuietHelper } from "@openrho/core/session/quiet-helper"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { Duration, Effect } from "effect"
import { TestClock } from "effect/testing"
import { tmpdirScoped } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"

const it = testEffect(
  AppNodeBuilder.build(LayerNode.group([Bus.node, Database.node, Session.node, SessionExecution.node])),
)

const setup = Effect.gen(function* () {
  const sessions = yield* Session.Service
  const { db } = yield* Database.Service
  const directory = AbsolutePath.make((yield* tmpdirScoped()).path)
  const parent = yield* sessions.create({ location: Location.Ref.make({ directory }), title: "Shop" })
  const child = yield* sessions.create({ parentID: parent.id, title: "Look for prices" })
  const told: { sessionID: Session.ID; item: SessionInbox.Item }[] = []
  const woken: Session.ID[] = []
  yield* QuietHelper.watch(
    {
      db,
      inbox: { admit: (request) => Effect.sync(() => void told.push(request)) as never },
      execution: { wake: (id) => Effect.sync(() => void woken.push(id)) },
    },
    {
      kind: "subagent",
      parentSessionID: parent.id,
      childSessionID: child.id,
      agent: "explore",
      description: "Look for prices",
    },
  ).pipe(Effect.forkScoped)
  const pass = (minutes: number) =>
    Effect.repeat(TestClock.adjust(Duration.minutes(1)).pipe(Effect.andThen(Effect.promise(() => Bun.sleep(5)))), {
      times: minutes - 1,
    })
  yield* Effect.promise(() => Bun.sleep(20))
  return { parent, child, told, woken, pass }
})

describe("a helper that goes quiet", () => {
  it.effect("wakes the chat that sent it, once, and says which helper it is", () =>
    Effect.gen(function* () {
      const { parent, child, told, woken, pass } = yield* setup
      yield* pass(QUIET_MINUTES - 1)
      expect(told).toEqual([])
      yield* pass(2)
      expect(told).toHaveLength(1)
      expect(told[0]).toMatchObject({ sessionID: parent.id, item: { type: "synthetic", delivery: "steer" } })
      expect(JSON.stringify(told[0])).toContain(child.id)
      expect(woken).toEqual([parent.id])
      yield* pass(QUIET_MINUTES * 2)
      expect(told).toHaveLength(1)
    }),
  )

  it.effect("starts again when the helper moves", () =>
    Effect.gen(function* () {
      const { child, told, pass } = yield* setup
      const bus = yield* Bus.Service
      yield* pass(QUIET_MINUTES - 2)
      yield* bus.publish(SessionEvent.Step.Started, {
        sessionID: child.id,
        assistantMessageID: SessionMessage.ID.create(),
        agent: Agent.ID.make("explore"),
        model: Model.Ref.make({ id: Model.ID.make("m"), providerID: Provider.ID.make("test") }),
        started: 0,
      })
      yield* pass(QUIET_MINUTES - 2)
      expect(told).toEqual([])
      yield* pass(4)
      expect(told).toHaveLength(1)
    }),
  )
})
