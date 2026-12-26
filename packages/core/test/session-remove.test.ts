import { describe, expect } from "bun:test"
import { Context, Effect, Layer, Scope } from "effect"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { Database } from "@openrho/core/database/database"
import { Bus } from "@openrho/core/bus"
import { Form } from "@openrho/core/form"
import { Job } from "@openrho/core/job"
import { Instance } from "@openrho/core/instance/service"
import { Location } from "@openrho/core/location"
import { Project } from "@openrho/core/project"
import { AbsolutePath } from "@openrho/core/schema"
import { Session } from "@openrho/core/session"
import { SessionExecution } from "@openrho/core/session/execution"
import { SessionModelTransport } from "@openrho/core/session/model-transport"
import { SessionProjector } from "@openrho/core/session/projector"
import { SessionStore } from "@openrho/core/session/store"
import { SessionEnvironment } from "@openrho/core/session/environment"
import { LocationServiceMap } from "@openrho/core/location-services"
import { testEffect } from "./lib/effect"
import { globalProjectNode } from "./lib/project"
import { offlineModels } from "./fixture/models"
import { tmpdirScoped } from "./fixture/tmpdir"

const closed: Session.ID[] = []
const transportScopes = new Set<Scope.Scope>()
const transport = Layer.effect(
  SessionModelTransport.Service,
  Effect.gen(function* () {
    const scope = yield* Scope.Scope
    transportScopes.add(scope)
    yield* Effect.addFinalizer(() => Effect.sync(() => transportScopes.delete(scope)))
    return SessionModelTransport.Service.of({
      bind: () => ({ execute: () => Effect.die("Unexpected WebSocket execution") }),
      close: (sessionID) => Effect.sync(() => closed.push(sessionID)),
      closeAll: Effect.void,
    })
  }),
)
const sessions = (execution = SessionExecution.noopLayer) =>
  AppNodeBuilder.build(
    LayerNode.group([
      Database.node,
      Bus.node,
      SessionProjector.node,
      SessionStore.node,
      SessionEnvironment.node,
      Session.node,
      Job.node,
      Instance.node,
      LocationServiceMap.node,
    ]),
    [
      Project.node.replace(globalProjectNode),
      SessionExecution.node.replace(execution),
      SessionModelTransport.node.replace(transport),
      offlineModels,
    ],
  )

const it = testEffect(sessions())

// 2.5.10, 23 Dec 2026: a chat stuck in a run that never ended could not be deleted.
const stuck = testEffect(
  sessions(
    Layer.effect(
      SessionExecution.Service,
      Effect.gen(function* () {
        const execution = yield* SessionExecution.Service
        return SessionExecution.Service.of({ ...execution, awaitIdle: () => Effect.never })
      }),
    ).pipe(Layer.provide(SessionExecution.noopLayer)),
  ),
)

describe("Session.remove with a run that never ends", () => {
  stuck.live(
    "removes the session all the same, and ends its commands",
    () =>
      Effect.gen(function* () {
        const temporary = yield* tmpdirScoped()
        const session = yield* Session.Service
        const chat = yield* session.create({
          location: Location.Ref.make({ directory: AbsolutePath.make(temporary.path) }),
        })

        const jobs = yield* Job.Service
        const stopped: string[] = []
        yield* jobs.start({
          id: "sh_left",
          type: "shell",
          background: true,
          recovery: { kind: "shell", sessionID: chat.id, shellID: "sh_left", command: "sleep 1000" },
          run: Effect.never,
          cancel: Effect.sync(() => stopped.push("sh_left")),
        })

        yield* session.remove(chat.id)

        expect((yield* session.list()).data).toEqual([])
        // Nothing would show or stop its commands any more.
        expect(stopped).toEqual(["sh_left"])
        expect(yield* jobs.runningBackground).toEqual([])
      }),
    15_000,
  )
})

describe("Session.remove", () => {
  it.effect("removes a session and its children", () =>
    Effect.gen(function* () {
      const temporary = yield* tmpdirScoped()
      const location = Location.Ref.make({ directory: AbsolutePath.make(temporary.path) })
      const session = yield* Session.Service
      const parent = yield* session.create({ location })
      const child = yield* session.create({ parentID: parent.id })
      yield* session.environment({ sessionID: parent.id, variables: { SESSION_ENV: "parent" } })
      yield* session.environment({ sessionID: child.id, variables: { SESSION_ENV: "child" } })
      const locations = yield* LocationServiceMap.Service
      yield* Effect.acquireRelease(locations.contextEffect(location), () => locations.invalidate(location))
      closed.length = 0

      yield* session.remove(parent.id)

      expect((yield* session.list()).data).toEqual([])
      expect(closed).toEqual([parent.id, child.id])
      const environments = yield* SessionEnvironment.Service
      expect(yield* environments.get(parent.id)).toBeUndefined()
      expect(yield* environments.get(child.id)).toBeUndefined()
      expect(yield* Effect.result(session.get(parent.id))).toMatchObject({ _tag: "Failure" })
      expect(yield* Effect.result(session.get(child.id))).toMatchObject({ _tag: "Failure" })
    }),
  )

  it.live("removes unloaded sessions and children without initializing an instance", () =>
    Effect.gen(function* () {
      const temporary = yield* tmpdirScoped()
      const sessions = yield* Session.Service
      const locations = yield* LocationServiceMap.Service
      const parent = yield* sessions.create({
        location: Location.Ref.make({ directory: AbsolutePath.make(temporary.path) }),
      })
      const child = yield* sessions.create({ parentID: parent.id })
      closed.length = 0
      expect(yield* locations.keys).toEqual([])

      yield* sessions.remove(parent.id)

      expect(closed).toEqual([parent.id, child.id])
      expect(transportScopes.size).toBe(1)
      expect(yield* locations.keys).toEqual([])
      expect((yield* sessions.list()).data).toEqual([])
    }),
  )

  it.effect("clears the pending forms a removed session owned", () =>
    Effect.gen(function* () {
      const temporary = yield* tmpdirScoped()
      const location = Location.Ref.make({ directory: AbsolutePath.make(temporary.path) })
      const session = yield* Session.Service
      const parent = yield* session.create({ location })
      const locations = yield* LocationServiceMap.Service
      const context = yield* Effect.acquireRelease(locations.contextEffect(location), () =>
        locations.invalidate(location),
      )
      const forms = Context.get(context, Form.Service)
      const form = yield* forms.create({
        sessionID: parent.id,
        title: "Answer before deletion",
        fields: [{ key: "answer", type: "string" }],
      })
      expect((yield* forms.list({ sessionID: parent.id })).map((item) => item.id)).toEqual([form.id])

      yield* session.remove(parent.id)

      expect(yield* forms.list({ sessionID: parent.id })).toEqual([])
    }),
  )

  it.effect("fails when the session does not exist", () =>
    Effect.gen(function* () {
      const session = yield* Session.Service
      const sessionID = Session.ID.make("ses_missing")

      expect(yield* Effect.result(session.remove(sessionID))).toMatchObject({
        _tag: "Failure",
        failure: { _tag: "Session.NotFoundError", sessionID },
      })
    }),
  )
})
