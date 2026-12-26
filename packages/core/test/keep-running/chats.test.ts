import { describe, expect } from "bun:test"
import { DateTime, Deferred, Effect, Fiber, Layer } from "effect"
import { Database } from "@openrho/core/database/database"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { Bus } from "@openrho/core/bus"
import { Job } from "@openrho/core/job"
import { MoveChats } from "@openrho/core/keep-running/chats"
import { Location } from "@openrho/core/location"
import { LocationServiceMap } from "@openrho/core/location-service-map"
import type { LocationServices } from "@openrho/core/location-services"
import { Project } from "@openrho/core/project"
import { AbsolutePath } from "@openrho/core/schema"
import { Session } from "@openrho/core/session"
import { SessionExecution } from "@openrho/core/session/execution"
import { SessionInbox } from "@openrho/core/session/inbox"
import { SessionMessage } from "@openrho/core/session/message"
import { SessionProjector } from "@openrho/core/session/projector"
import { SessionRunner } from "@openrho/core/session/runner/index"
import { SessionStore } from "@openrho/core/session/store"
import { eq } from "drizzle-orm"
import { SessionMessageTable, SessionTable } from "@openrho/core/session/sql"
import { SessionTransfer } from "@openrho/core/session/transfer"
import { Agent } from "@openrho/core/agent"
import { makeLocationServiceMap } from "../fixture/location-service-map"
import { testEffect } from "../lib/effect"
import { globalProjectNode } from "../lib/project"

const drained: string[] = []
let gate: Deferred.Deferred<void> | undefined
const runner = Layer.succeed(
  SessionRunner.Service,
  SessionRunner.Service.of({
    drain: ({ sessionID }) =>
      Effect.gen(function* () {
        drained.push(sessionID)
        if (gate) yield* Deferred.await(gate)
        return SessionRunner.DrainResult.Complete()
      }),
  }),
)
const it = testEffect(
  AppNodeBuilder.build(
    LayerNode.group([
      Database.node,
      Bus.node,
      Job.node,
      SessionProjector.node,
      SessionInbox.node,
      SessionStore.node,
      SessionExecution.node,
      Session.node,
      SessionTransfer.node,
      MoveChats.node,
    ]),
    [
      Bus.node.replace(Bus.configured({ persist: true })),
      Project.node.replace(globalProjectNode),
      LocationServiceMap.node.replace(
        Layer.effect(
          LocationServiceMap.Service,
          makeLocationServiceMap(() => runner as unknown as Layer.Layer<LocationServices>),
        ),
      ),
    ],
  ),
)
const home = Location.Ref.make({ directory: AbsolutePath.make("/project") })
const there = Location.Ref.make({ directory: AbsolutePath.make("/home/space/work") })
const said = (text: string, at: number): SessionMessage.Info => ({
  id: SessionMessage.ID.create(),
  type: "user",
  text,
  time: { created: DateTime.makeUnsafe(at) },
})
const texts = (messages: readonly SessionMessage.Info[]) =>
  messages.map((message) => (message.type === "user" ? message.text : message.type))

/** A chat with a helper, and the helper's own helper. */
const family = Effect.gen(function* () {
  drained.length = 0
  gate = undefined
  const session = yield* Session.Service
  const transfer = yield* SessionTransfer.Service
  const chats = yield* MoveChats.Service
  const make = Effect.fnUntraced(function* (title: string, parentID?: Session.ID) {
    const info = { ...(yield* session.create({ location: home, title })), id: Session.ID.create(), parentID }
    yield* transfer.import({ data: { info, messages: [said(title, 1)] }, location: home })
    return info.id
  })
  const top = yield* make("chat")
  const helper = yield* make("helper", top)
  const inner = yield* make("inner", helper)
  return { session, transfer, chats, make, top, all: [top, helper, inner] }
})

describe("a chat that is held for a move", () => {
  it.effect("takes no message and runs nothing, itself and its helpers, until the same move lets go", () =>
    Effect.gen(function* () {
      const { session, chats, top, all } = yield* family
      const execution = yield* SessionExecution.Service
      expect(yield* chats.hold(top, { move: "mov_1", to: "My server" })).toEqual(all)

      for (const id of all) {
        const error = yield* session.prompt({ sessionID: id, text: "hello" }).pipe(Effect.flip)
        expect(error._tag).toBe("Session.ClosedError")
        expect(error.message).toContain("My server")
        yield* execution.wake(id)
        yield* execution.resume(id)
        expect(yield* session.inbox(id)).toEqual([])
      }
      expect(drained).toEqual([])

      yield* chats.release("mov_other")
      yield* execution.resume(top)
      expect(drained).toEqual([])
      yield* chats.release("mov_1")
      yield* execution.resume(top)
      expect(drained).toEqual([top])
    }),
  )

  it.effect("a note of ours that waits for the next message does not keep it here: it goes along", () =>
    Effect.gen(function* () {
      const { session, chats, top } = yield* family
      yield* session.synthetic({ sessionID: top, text: "The command ended", resume: false })
      expect(yield* chats.busy(top)).toEqual([])
      yield* chats.hold(top, { move: "mov_1", to: "My server" })
      expect(yield* session.inbox(top)).toEqual([])
      expect(texts((yield* chats.pack(top))[0]!.messages)).toEqual(["chat", "synthetic"])
      expect(drained).toEqual([])
    }),
  )

  it.effect("what waits in its inbox is still there and runs when it is let go", () =>
    Effect.gen(function* () {
      const { session, chats, top } = yield* family
      const inbox = yield* SessionInbox.Service
      yield* inbox.admit({
        id: SessionMessage.ID.create(),
        sessionID: top,
        item: { type: "user", delivery: "steer", payload: { text: "first" } },
      })
      expect(yield* chats.busy(top)).toEqual(["messages"])
      yield* chats.hold(top, { move: "mov_1", to: "My server" })
      expect(yield* session.inbox(top)).toHaveLength(1)
      yield* chats.release("mov_1")
      const execution = yield* SessionExecution.Service
      yield* execution.awaitIdle(top)
      expect(drained).toEqual([top])
    }),
  )

  it.effect("says what still works, in the chat or a helper", () =>
    Effect.gen(function* () {
      const { chats, top, all } = yield* family
      expect(yield* chats.busy(top)).toEqual([])
      gate = yield* Deferred.make<void>()
      const execution = yield* SessionExecution.Service
      const running = yield* execution.resume(all[2]!).pipe(Effect.forkChild({ startImmediately: true }))
      yield* Effect.yieldNow
      expect(yield* chats.busy(top)).toEqual(["working"])
      yield* Deferred.succeed(gate, undefined)
      yield* Fiber.join(running)
      expect(yield* chats.busy(top)).toEqual([])
    }),
  )

  it.effect("another move cannot take it, and the same move may ask twice", () =>
    Effect.gen(function* () {
      const { chats, top, all } = yield* family
      yield* chats.hold(top, { move: "mov_1", to: "My server" })
      expect(yield* chats.hold(top, { move: "mov_1", to: "My server" })).toEqual(all)
      const error = yield* chats.hold(top, { move: "mov_2", to: "Another" }).pipe(Effect.flip)
      expect(error.message).toContain("already")
    }),
  )
})

describe("what travels", () => {
  it.effect("arrives held, with its helpers, and brings no yes along", () =>
    Effect.gen(function* () {
      const { session, transfer, chats, top, all } = yield* family
      yield* session.setPermissions({
        sessionID: top,
        permissions: [
          { action: "shell", resource: "*", effect: "allow" },
          { action: "edit", resource: "secret/*", effect: "deny" },
          { action: "web", resource: "*", effect: "ask" },
        ],
      })
      const packed = yield* chats.pack(top)
      expect(packed.map((item) => item.info.id)).toEqual(all)
      expect(packed[0]!.info.permissions).toEqual([
        { action: "edit", resource: "secret/*", effect: "deny" },
        { action: "web", resource: "*", effect: "ask" },
      ])

      // The same file cannot arrive where it came from, so the server gets it under names of its own.
      const ids = new Map(all.map((id) => [id, Session.ID.create()]))
      const other = packed.map((item) => ({
        info: { ...item.info, id: ids.get(item.info.id)!, parentID: item.info.parentID && ids.get(item.info.parentID) },
        messages: item.messages.map((message) => ({ ...message, id: SessionMessage.ID.create() })),
      }))
      yield* chats.place(other, { move: "mov_1", to: "Ann's computer", location: () => there })
      yield* chats.place(other, { move: "mov_1", to: "Ann's computer", location: () => there })
      const arrived = other[0]!.info.id
      expect((yield* session.get(arrived)).location.directory).toBe(there.directory)
      expect(yield* chats.family(arrived)).toEqual([...ids.values()])
      const execution = yield* SessionExecution.Service
      yield* execution.resume(arrived)
      expect(drained).toEqual([])
      expect(yield* transfer.export({ sessionID: arrived }).pipe(Effect.map((data) => texts(data.messages)))).toEqual([
        "chat",
      ])
    }),
  )

  it.effect("comes back as what was said since, with helpers made there, and nothing twice", () =>
    Effect.gen(function* () {
      const { session, transfer, chats, make, top, all } = yield* family
      const went = yield* chats.pack(top)
      yield* chats.hold(top, { move: "mov_1", to: "My server" })
      const made = Session.ID.create()
      const back = [
        {
          info: { ...went[0]!.info, permissions: [{ action: "shell", resource: "*", effect: "allow" as const }] },
          messages: [...went[0]!.messages, said("in the night", 9)],
        },
        ...went.slice(1),
        { info: { ...went[1]!.info, id: made, title: "made there" }, messages: [said("helper there", 8)] },
      ]
      for (let time = 0; time < 2; time++)
        yield* chats.take(back, { move: "mov_1", to: "My server", root: top, location: () => home })
      expect(texts(yield* session.messages({ sessionID: top, order: "asc" }))).toEqual(["chat", "in the night"])
      expect(yield* chats.family(top)).toContain(made)
      expect((yield* session.get(top)).permissions).toBeUndefined()

      // A chat of another family is not the server's to touch, whatever it sends.
      const mine = yield* make("not yours")
      const theirs = yield* transfer.export({ sessionID: mine })
      const evil = [...back, { ...theirs, messages: [...theirs.messages, said("planted", 9)] }]
      const error = yield* chats
        .take(evil, { move: "mov_1", to: "My server", root: top, location: () => home })
        .pipe(Effect.flip)
      expect(error.message).toContain("does not belong")
      expect(texts(yield* session.messages({ sessionID: mine, order: "asc" }))).toEqual(["not yours"])
      expect(all).toContain(top)
    }),
  )

  it.effect("takes no other agent or model and is not deleted at home while it is away", () =>
    Effect.gen(function* () {
      const { session, chats, top, all } = yield* family
      yield* chats.hold(top, { move: "mov_1", to: "My server" })
      expect((yield* session.get(top)).away).toBe("My server")
      expect((yield* chats.pack(top))[0]!.info.away).toBeUndefined()
      for (const id of all) {
        const answers = [
          yield* session.switchAgent({ sessionID: id, agent: Agent.ID.make("plan") }).pipe(Effect.flip),
          yield* session.remove(id).pipe(Effect.flip),
          yield* session.remove(id, { move: "mov_2" }).pipe(Effect.flip),
        ]
        expect(answers.map((error) => error._tag)).toEqual(answers.map(() => "Session.ClosedError"))
      }
      yield* chats.release("mov_1")
      expect((yield* session.get(top)).away).toBeUndefined()
      yield* session.switchAgent({ sessionID: top, agent: Agent.ID.make("plan") })
      yield* session.remove(top)
    }),
  )
  it.effect("counts as it stands at the server when a message was undone there", () =>
    Effect.gen(function* () {
      const { session, chats, top } = yield* family
      const went = yield* chats.pack(top)
      yield* chats.hold(top, { move: "mov_1", to: "My server" })
      const back = [{ ...went[0]!, messages: [said("said anew", 9), said("and more", 10)] }, ...went.slice(1)]
      for (let time = 0; time < 2; time++)
        yield* chats.take(back, { move: "mov_1", to: "My server", root: top, location: () => home })
      expect(texts(yield* session.messages({ sessionID: top, order: "asc" }))).toEqual(["said anew", "and more"])
    }),
  )
  it.effect("comes home though an answer broke off here before it left", () =>
    Effect.gen(function* () {
      const { session, chats, top } = yield* family
      const { db } = yield* Database.Service
      yield* db
        .insert(SessionMessageTable)
        .values({
          id: SessionMessage.ID.create(),
          session_id: top,
          type: "assistant",
          seq: 900,
          time_created: 2,
          data: { time: { created: 2 }, agent: "build", model: { id: "m", providerID: "p" }, content: [] } as never,
        })
        .run()
      const went = yield* chats.pack(top)
      yield* chats.hold(top, { move: "mov_1", to: "My server" })
      const back = [{ ...went[0]!, messages: [...went[0]!.messages, said("in the night", 9)] }, ...went.slice(1)]
      yield* chats.take(back, { move: "mov_1", to: "My server", root: top, location: () => home })
      expect(texts(yield* session.messages({ sessionID: top, order: "asc" }))).toEqual(
        expect.arrayContaining(["chat", "assistant", "in the night"]),
      )
    }),
  )
  it.effect("what the person undid here does not appear again at the server", () =>
    Effect.gen(function* () {
      const { session, chats, transfer, top } = yield* family
      const { messages, info } = yield* transfer.export({ sessionID: top })
      const undone = said("never mind", 2)
      yield* transfer.append({ data: { info, messages: [...messages, undone] } })
      const { db } = yield* Database.Service
      yield* db
        .update(SessionTable)
        .set({ revert: { messageID: undone.id } })
        .where(eq(SessionTable.id, top))
        .run()
      expect(texts((yield* chats.pack(top))[0]!.messages)).toEqual(["chat"])
      expect(texts(yield* session.messages({ sessionID: top, order: "asc" }))).toEqual(["chat", "never mind"])
    }),
  )
})
