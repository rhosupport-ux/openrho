import { describe, expect } from "bun:test"
import { DateTime, Effect } from "effect"
import { Money } from "@openrho/schema/money"
import { Database } from "@openrho/core/database/database"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { Bus } from "@openrho/core/bus"
import { Location } from "@openrho/core/location"
import { LocationServiceMap } from "@openrho/core/location-service-map"
import { Project } from "@openrho/core/project"
import { AbsolutePath } from "@openrho/core/schema"
import { Session } from "@openrho/core/session"
import { SessionExecution } from "@openrho/core/session/execution"
import { SessionInbox } from "@openrho/core/session/inbox"
import { SessionMessage } from "@openrho/core/session/message"
import { SessionProjector } from "@openrho/core/session/projector"
import { SessionTransfer } from "@openrho/core/session/transfer"
import { promptLocationNode } from "./fixture/prompt-location"
import { testEffect } from "./lib/effect"
import { globalProjectNode } from "./lib/project"

const it = testEffect(
  AppNodeBuilder.build(
    LayerNode.group([
      Database.node,
      Bus.node,
      SessionProjector.node,
      SessionInbox.node,
      Session.node,
      SessionTransfer.node,
    ]),
    [
      Bus.node.replace(Bus.configured({ persist: true })),
      Project.node.replace(globalProjectNode),
      LocationServiceMap.node.replace(promptLocationNode),
      SessionExecution.node.replace(SessionExecution.noopLayer),
    ],
  ),
)
const location = Location.Ref.make({ directory: AbsolutePath.make("/project") })
const said = (text: string, at: number): SessionMessage.Info => ({
  id: SessionMessage.ID.create(),
  type: "user",
  text,
  time: { created: DateTime.makeUnsafe(at) },
})
const texts = (messages: readonly SessionMessage.Info[]) =>
  messages.map((message) => (message.type === "user" ? message.text : message.type))

/** A chat of two messages that is here, and what it looked like when it was exported. */
const chat = Effect.gen(function* () {
  const session = yield* Session.Service
  const transfer = yield* SessionTransfer.Service
  const template = yield* session.create({ location, title: "The morning list" })
  const info = { ...template, id: Session.ID.create() }
  yield* transfer.import({ data: { info, messages: [said("one", 1), said("two", 2)] }, location })
  return { session, transfer, data: yield* transfer.export({ sessionID: info.id }) }
})

describe("SessionTransfer.append", () => {
  it.effect("adds what was said since, after what is here, and takes the new totals", () =>
    Effect.gen(function* () {
      const { session, transfer, data } = yield* chat
      const back = {
        info: { ...data.info, title: "The morning list, done", cost: Money.USD.make(0.5) },
        messages: [...data.messages, said("three", 3), said("four", 4)],
      }

      expect(yield* transfer.append({ data: back })).toBe(2)

      const now = yield* session.messages({ sessionID: data.info.id, order: "asc" })
      expect(texts(now)).toEqual(["one", "two", "three", "four"])
      const info = yield* session.get(data.info.id)
      expect(info.cost).toBe(Money.USD.make(0.5))
      expect(info.title).toBe("The morning list, done")
      expect(info.location.directory).toBe(location.directory)
    }),
  )

  it.effect("adds nothing twice when the same answer comes again", () =>
    Effect.gen(function* () {
      const { session, transfer, data } = yield* chat
      const back = { ...data, messages: [...data.messages, said("three", 3)] }
      expect(yield* transfer.append({ data: back })).toBe(1)
      expect(yield* transfer.append({ data: back })).toBe(0)
      expect(texts(yield* session.messages({ sessionID: data.info.id, order: "asc" }))).toEqual(["one", "two", "three"])
    }),
  )

  it.effect("a new message after it still finds its place", () =>
    Effect.gen(function* () {
      const { session, transfer, data } = yield* chat
      const { db } = yield* Database.Service
      const bus = yield* Bus.Service
      yield* transfer.append({ data: { ...data, messages: [...data.messages, said("three", 3)] } })
      yield* session.prompt({ sessionID: data.info.id, text: "at home again", resume: false })
      yield* SessionInbox.promote(db, bus, data.info.id, "steer")
      expect(texts(yield* session.messages({ sessionID: data.info.id, order: "asc" }))).toEqual([
        "one",
        "two",
        "three",
        "at home again",
      ])
    }),
  )

  it.effect("refuses and changes nothing when this chat went on by itself, or the other one lost a message", () =>
    Effect.gen(function* () {
      const { session, transfer, data } = yield* chat
      for (const messages of [[data.messages[0]!, said("three", 3)], [data.messages[0]!], [said("other", 9)], []]) {
        const error = yield* transfer.append({ data: { ...data, messages } }).pipe(Effect.flip)
        expect(error._tag).toBe("SessionTransfer.DivergedError")
      }
      expect(texts(yield* session.messages({ sessionID: data.info.id, order: "asc" }))).toEqual(["one", "two"])
    }),
  )

  it.effect("refuses a message that belongs to another chat, and a chat that is not here", () =>
    Effect.gen(function* () {
      const { transfer, data } = yield* chat
      const other = yield* chat
      const taken = { ...data, messages: [...data.messages, other.data.messages[0]!] }
      expect((yield* transfer.append({ data: taken }).pipe(Effect.flip))._tag).toBe(
        "SessionTransfer.MessageConflictError",
      )
      const gone = { ...data, info: { ...data.info, id: Session.ID.create() } }
      expect((yield* transfer.append({ data: gone }).pipe(Effect.flip))._tag).toBe("Session.NotFoundError")
    }),
  )
})
