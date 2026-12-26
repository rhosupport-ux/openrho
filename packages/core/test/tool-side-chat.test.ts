import { describe, expect } from "bun:test"
import { Bus } from "@openrho/core/bus"
import { Location } from "@openrho/core/location"
import { Plugin } from "@openrho/core/plugin"
import { PluginHost } from "@openrho/core/plugin/host"
import { PluginHooks } from "@openrho/core/plugin/hooks"
import { Session } from "@openrho/core/session"
import { SessionBeside } from "@openrho/core/session/beside"
import { SessionEvent } from "@openrho/core/session/event"
import { SessionInbox } from "@openrho/core/session/inbox"
import { Tool } from "@openrho/core/tool"
import { SideChatTool } from "@openrho/core/tool/plugin/side-chat"
import { Agent } from "@openrho/core/agent"
import { Model } from "@openrho/core/model"
import { Provider } from "@openrho/core/provider"
import { SessionMessage } from "@openrho/core/session/message"
import { Effect } from "effect"
import { testEffect } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { executeTool, toolIdentity } from "./lib/tool"
import { makePluginTestLayer } from "./plugin/fixture"

const it = testEffect(makePluginTestLayer(permissionLayer()))

const setup = Effect.gen(function* () {
  const sessions = yield* Session.Service
  const inbox = yield* SessionInbox.Service
  const { directory } = yield* Location.Service
  yield* SideChatTool.Plugin.effect(yield* PluginHost.make(yield* Plugin.Service, "test"))
  const registry = yield* Tool.Service
  const location = Location.Ref.make({ directory })
  const main = yield* sessions.create({ location, title: "The order button" })
  const side = yield* sessions.create({
    location,
    title: "Side",
    metadata: { [SessionBeside.besideKey]: { sessionID: main.id, title: "The order button" } },
  })
  let calls = 0
  /** The person says something beside, and the side chat has read it. */
  const say = (text: string, from = side.id, metadata?: Record<string, string>) =>
    sessions
      .prompt({ sessionID: from, text, resume: false, metadata })
      .pipe(Effect.andThen(inbox.promote(from, "steer")), Effect.orDie)
  const call = (name: string, from = side.id) =>
    executeTool(registry, {
      sessionID: from,
      ...toolIdentity,
      call: { type: "tool-call", id: `call-${calls++}`, name, input: {} },
    }).pipe(Effect.map((result) => ({ said: JSON.stringify(result), beside: result.metadata?.beside })))
  // Everything that reached the main chat, whether its turn has already taken it or not.
  const reached: { text: string; delivery: string }[] = []
  const bus = yield* Bus.Service
  yield* Effect.acquireRelease(
    bus.listen((event) =>
      Effect.sync(() => {
        if (event.type !== "session.inbox.enqueued") return
        // SAFETY: the event was just told apart by its type.
        const { sessionID, item } = event.data as typeof SessionEvent.InboxEnqueued.data.Type
        if (sessionID === main.id && item.type === "user")
          reached.push({ text: item.payload.text, delivery: item.delivery })
      }),
    ),
    (stop) => stop,
  )
  const waiting = Effect.sync(() => [...reached])
  /** The side chat reads a file. */
  const look = Effect.gen(function* () {
    const assistantMessageID = SessionMessage.ID.create()
    const model = { id: Model.ID.make("model"), providerID: Provider.ID.make("provider") }
    yield* bus.publish(SessionEvent.Step.Started, {
      sessionID: side.id,
      assistantMessageID,
      agent: Agent.defaultID,
      model,
      started: 1,
    })
    yield* bus.publish(SessionEvent.Tool.Input.Started, { sessionID: side.id, assistantMessageID, id: "read", name: "read" })
  })
  /** A real copy of the main chat, as the talk makes it. */
  const copy = Effect.gen(function* () {
    // The person's order came a moment before the talk.
    yield* Effect.sleep("5 millis")
    const made = yield* sessions.fork({ sessionID: main.id })
    yield* sessions.setMetadata({
      sessionID: made.id,
      metadata: { [SessionBeside.besideKey]: { sessionID: main.id, title: "The order button" } },
    })
    return made
  })
  return { sessions, main, side, say, look, call, waiting, copy }
})

const delegated = (instruction: string) =>
  `Voice delegation. Answer beside.\n${JSON.stringify({ instruction, main: { said: "stop the main chat" }, transcript_delta: [] })}`

describe("what a side chat may do to the chat it stands beside", () => {
  it.live("passes the person's whole sentence on, once, and it waits for the end of the running turn", () =>
    Effect.gen(function* () {
      const { say, call, waiting } = yield* setup
      yield* say(delegated("Tell it to also write the tests"))
      expect((yield* call(SideChatTool.TELL)).beside).toBe("told")
      expect((yield* call(SideChatTool.TELL)).beside).toBe("told")
      expect(yield* waiting).toEqual([{ text: "Tell it to also write the tests", delivery: "queue" }])
    }),
  )

  it.live("two quick requests are both passed on, in order", () =>
    Effect.gen(function* () {
      const { say, call, waiting } = yield* setup
      yield* say(delegated("Dile que escriba las pruebas"))
      yield* say(delegated("Y que cambie el color"))
      expect((yield* call(SideChatTool.TELL)).beside).toBe("told")
      expect((yield* call(SideChatTool.TELL)).beside).toBe("told")
      expect(yield* waiting).toEqual([{ text: "Dile que escriba las pruebas\nY que cambie el color", delivery: "queue" }])
    }),
  )

  it.live("an order the main chat still works on, copied along, is never sent to it again", () =>
    Effect.gen(function* () {
      const { main, say, call, waiting, copy } = yield* setup
      yield* say("Build the whole order page", main.id)
      const before = (yield* waiting).length
      const made = yield* copy
      yield* say(delegated("Also write the tests"), made.id)
      yield* say(delegated("And make it blue"), made.id)
      expect((yield* call(SideChatTool.TELL, made.id)).beside).toBe("told")
      expect((yield* waiting).slice(before)).toEqual([
        { text: "Also write the tests\nAnd make it blue", delivery: "queue" },
      ])
    }),
  )

  // A piece of a sentence can say the opposite of it, so the model never chooses one.
  const sentences = [
    ["Spanish", "Dile que también escriba las pruebas"],
    ["German", "Bitte lösch die Tests auf keinen Fall"],
    ["Japanese", "テストも書くように伝えて"],
    ["English", "Don't delete the old database, right?"],
    ["an English question", "Should it delete the old database?"],
  ] as const

  sentences.forEach(([language, said]) =>
    it.live(`hands ${language} on word for word, never a piece of it`, () =>
      Effect.gen(function* () {
        const { say, call, waiting } = yield* setup
        yield* say(delegated(said))
        expect((yield* call(SideChatTool.TELL)).beside).toBe("told")
        expect(yield* waiting).toEqual([{ text: said, delivery: "queue" }])
      }),
    ),
  )

  it.live("neither passes on nor stops once it has looked at something: a file is never an order", () =>
    Effect.gen(function* () {
      const { say, look, call, waiting } = yield* setup
      yield* say(delegated("What does PLAN.md say?"))
      yield* look
      expect((yield* call(SideChatTool.TELL)).said).toContain("looked at other things")
      expect((yield* call(SideChatTool.STOP)).said).toContain("looked at other things")
      expect(yield* waiting).toEqual([])
    }),
  )

  it.live("only a person's message can ask, not another chat's and not a timer's", () =>
    Effect.gen(function* () {
      const { say, call, waiting } = yield* setup
      yield* say("Also write the tests", undefined, { automation: "auto_1" })
      expect((yield* call(SideChatTool.TELL)).said).toContain("Only the person")
      expect(yield* waiting).toEqual([])
    }),
  )

  it.live("stopping a chat that stands still says that nothing was stopped", () =>
    Effect.gen(function* () {
      const { say, call } = yield* setup
      yield* say(delegated("Páralo"))
      expect(yield* call(SideChatTool.STOP)).toMatchObject({ beside: "idle" })
    }),
  )

  it.live("a side chat is only ever offered what reads, whatever its rules were given since", () =>
    Effect.gen(function* () {
      const { side } = yield* setup
      const hooks = yield* PluginHooks.Service
      const names = ["read", "glob", "grep", "websearch", "browser_click", "execute", "shell", "write", "skill", "shop_send_mail"]
      // SAFETY: the hook reads only the chat and its tools.
      const event = {
        sessionID: side.id,
        tools: Object.fromEntries(names.map((name) => [name, {}])),
        messages: [],
        system: [],
      } as unknown as PluginHooks.Domains["session"]["context"]
      const tools = (yield* hooks.trigger("session", "context", event)).tools
      expect(Object.keys(tools)).toEqual(["read", "glob", "grep", "websearch"])
    }),
  )

  it.live("any other chat neither has these tools nor can use them", () =>
    Effect.gen(function* () {
      const { say, call, main, side } = yield* setup
      yield* say("Stop it", main.id)
      expect((yield* call(SideChatTool.STOP, main.id)).said).toContain("Only the side chat")
      const hooks = yield* PluginHooks.Service
      const shown = (sessionID: Session.ID) =>
        Effect.gen(function* () {
          const tools = { [SideChatTool.TELL]: {}, [SideChatTool.STOP]: {}, read: {} }
          // SAFETY: the hook reads only the chat and its tools.
          const event = { sessionID, tools, messages: [], system: [] } as unknown as PluginHooks.Domains["session"]["context"]
          return Object.keys((yield* hooks.trigger("session", "context", event)).tools)
        })
      expect(yield* shown(main.id)).toEqual(["read"])
      expect(yield* shown(side.id)).toEqual([SideChatTool.TELL, SideChatTool.STOP, "read"])
    }),
  )
})
