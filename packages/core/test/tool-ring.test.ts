import { describe, expect } from "bun:test"
import { Form } from "@openrho/core/form"
import { Location } from "@openrho/core/location"
import { Plugin } from "@openrho/core/plugin"
import { PluginHost } from "@openrho/core/plugin/host"
import { NoticeRules } from "@openrho/core/notice-rules"
import { Session } from "@openrho/core/session"
import { Tool } from "@openrho/core/tool"
import { RingTool } from "@openrho/core/tool/plugin/ring"
import { ForYou } from "@openrho/schema/for-you"
import { Ring } from "@openrho/schema/ring"
import { Duration, Effect, Fiber } from "effect"
import { testEffect } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { executeTool, toolIdentity } from "./lib/tool"
import { makePluginTestLayer } from "./plugin/fixture"

const it = testEffect(makePluginTestLayer(permissionLayer({ assert: () => Effect.void })))

const setup = Effect.gen(function* () {
  const sessions = yield* Session.Service
  const forms = yield* Form.Service
  const { directory } = yield* Location.Service
  yield* RingTool.Plugin.effect(yield* PluginHost.make(yield* Plugin.Service, "test"))
  const registry = yield* Tool.Service
  const session = yield* sessions.create({ location: Location.Ref.make({ directory }) })
  // Each case has its own memory of who was told "not now".
  const held = new Map<string, number>()
  const call = (why: string) =>
    executeTool(registry, {
      sessionID: session.id,
      ...toolIdentity,
      call: { type: "tool-call", id: `call-${why}`, name: RingTool.name, input: { why } },
    }).pipe(Effect.provideService(RingTool.Held, held))
  const ringing = Effect.gen(function* () {
    while (true) {
      const open = yield* forms.list({ sessionID: session.id })
      if (open.length > 0) return open
      yield* Effect.sleep("5 millis")
    }
  })
  const metadata = sessions.get(session.id).pipe(Effect.map((info) => info.metadata))
  return { forms, session, call, ringing, metadata }
})

describe("call", () => {
  it.live("rings with who and why, and gives the agent the person's words back", () =>
    Effect.gen(function* () {
      const { forms, call, ringing } = yield* setup
      const waiting = yield* Effect.forkScoped(call("The build is stuck."))
      const [ring] = yield* ringing
      expect(ring?.metadata).toMatchObject({ kind: "ring", who: toolIdentity.agent, why: "The build is stuck." })
      yield* forms.reply({ id: ring!.id, answer: { answer: "Go on without it." } })
      const result = yield* Fiber.join(waiting)
      expect(result.status).toBe("completed")
      expect(JSON.stringify(result)).toContain("Go on without it.")
    }),
  )

  it.live("says 'later' when the person says not now", () =>
    Effect.gen(function* () {
      const { forms, call, ringing } = yield* setup
      const waiting = yield* Effect.forkScoped(call("Which one?"))
      const [ring] = yield* ringing
      yield* forms.reply({ id: ring!.id, answer: { answer: Ring.LATER } })
      expect(JSON.stringify(yield* Fiber.join(waiting))).toContain("10 minutes")
    }),
  )

  it.live("offers no answer that promises a voice: the terminal shows these and has none", () =>
    Effect.gen(function* () {
      const { forms, call, ringing } = yield* setup
      const waiting = yield* Effect.forkScoped(call("Quick one?"))
      const [ring] = yield* ringing
      const offered = JSON.stringify(ring?.fields)
      expect(offered).toContain(Ring.OPENED)
      expect(offered).not.toContain(Ring.ANSWERED)
      yield* forms.reply({ id: ring!.id, answer: { answer: Ring.OPENED } })
      expect(JSON.stringify(yield* Fiber.join(waiting))).not.toContain("read aloud")
    }),
  )

  it.live("a missed ring keeps the card that still asks, and adds the call to it", () =>
    Effect.gen(function* () {
      const { session, call, metadata } = yield* setup
      const sessions = yield* Session.Service
      const asking = { id: "c1", sessionID: session.id, time: 1, title: "Red or blue?", text: "Pick one.", asks: true }
      yield* sessions.setMetadata({ sessionID: session.id, metadata: { [ForYou.metadataKey]: asking } })
      yield* call("Are you there?").pipe(Effect.provideService(RingTool.RingsFor, Duration.millis(30)))
      expect((yield* metadata)?.[ForYou.metadataKey]).toMatchObject({
        id: "c1",
        title: "Red or blue?",
        text: "Pick one.\n\nYou also missed a call: Are you there?",
        asks: true,
      })
    }),
  )

  // finish-5's M2: "not now" must hold, or an agent in a loop rings again at once.
  it.live("after 'not now' the same agent cannot ring again until the time is over", () =>
    Effect.gen(function* () {
      const { forms, session, call, ringing } = yield* setup
      const first = yield* Effect.forkScoped(
        call("Which one?").pipe(Effect.provideService(RingTool.HeldFor, Duration.millis(300))),
      )
      const [ring] = yield* ringing
      yield* forms.reply({ id: ring!.id, answer: { answer: Ring.LATER } })
      yield* Fiber.join(first)
      const again = yield* call("Now?").pipe(Effect.provideService(RingTool.RingsFor, Duration.millis(30)))
      expect(JSON.stringify(again)).toContain("Not rung")
      expect(yield* forms.list({ sessionID: session.id })).toEqual([])
      yield* Effect.sleep("350 millis")
      const third = yield* Effect.forkScoped(call("Still?"))
      const [rings] = yield* ringing
      yield* forms.reply({ id: rings!.id, answer: { answer: "ok" } })
      expect(JSON.stringify(yield* Fiber.join(third))).toContain("ok")
    }),
  )

  it.live("a missed ring holds the next one too, also one that was already waiting", () =>
    Effect.gen(function* () {
      const { forms, session, call } = yield* setup
      const short = Effect.provideService(RingTool.RingsFor, Duration.millis(60))
      const first = yield* Effect.forkScoped(call("First").pipe(short))
      const second = yield* Effect.forkScoped(call("Second").pipe(short))
      const results = [yield* Fiber.join(first), yield* Fiber.join(second)].map((result) => JSON.stringify(result))
      expect(results.filter((text) => text.includes("Missed"))).toHaveLength(1)
      expect(results.filter((text) => text.includes("Not rung"))).toHaveLength(1)
      expect(yield* forms.list({ sessionID: session.id })).toEqual([])
    }),
  )

  it.live("tells the agent to talk when the person picks up", () =>
    Effect.gen(function* () {
      const { forms, call, ringing } = yield* setup
      const waiting = yield* Effect.forkScoped(call("Got a minute?"))
      const [ring] = yield* ringing
      yield* forms.reply({ id: ring!.id, answer: { answer: Ring.ANSWERED } })
      expect(JSON.stringify(yield* Fiber.join(waiting))).toContain("They picked up")
    }),
  )

  it.live("an unanswered ring is missed, stops ringing, and stands in For You with its words", () =>
    Effect.gen(function* () {
      const { forms, session, call, metadata } = yield* setup
      const result = yield* call("Are you there?").pipe(
        Effect.provideService(RingTool.RingsFor, Duration.millis(30)),
      )
      expect(JSON.stringify(result)).toContain("Missed")
      expect(yield* forms.list({ sessionID: session.id })).toEqual([])
      expect((yield* metadata)?.[ForYou.metadataKey]).toMatchObject({ title: "Are you there?", asks: true })
    }),
  )

  it.live("one rings at a time: the second waits, and its own time starts when it rings", () =>
    Effect.gen(function* () {
      const { forms, session, call, ringing } = yield* setup
      const first = yield* Effect.forkScoped(call("First"))
      const [one] = yield* ringing
      const second = yield* Effect.forkScoped(call("Second"))
      yield* Effect.sleep("50 millis")
      expect((yield* forms.list({ sessionID: session.id })).map((form) => form.title)).toEqual(["First"])
      yield* forms.reply({ id: one!.id, answer: { answer: "ok" } })
      yield* Fiber.join(first)
      const [two] = yield* ringing
      expect(two?.title).toBe("Second")
      yield* forms.reply({ id: two!.id, answer: { answer: "ok" } })
      yield* Fiber.join(second)
    }),
  )

  // Line 54: the choice in Settings or on the orb is what the tool does.
  it.live("does not ring an agent held to notes, and leaves nothing for one that may do neither", () =>
    Effect.gen(function* () {
      const { forms, session, call, metadata } = yield* setup
      const rules = yield* NoticeRules.Service
      yield* rules.agent(toolIdentity.agent, "off")
      expect(JSON.stringify(yield* call("Hello?"))).toContain("neither calls nor notes")
      expect((yield* metadata)?.[ForYou.metadataKey]).toBeUndefined()

      yield* rules.agent(toolIdentity.agent, "notes")
      expect(JSON.stringify(yield* call("Red or blue?"))).toContain("no calls")
      expect((yield* metadata)?.[ForYou.metadataKey]).toMatchObject({ title: "Red or blue?", asks: true })
      expect(yield* forms.list({ sessionID: session.id })).toEqual([])
    }),
  )

  it.live("a choice made while a ring waits its turn counts for that ring", () =>
    Effect.gen(function* () {
      const { forms, session, call, ringing, metadata } = yield* setup
      const rules = yield* NoticeRules.Service
      const waitsWhile = Effect.fnUntraced(function* (choice: "off" | "notes", why: string) {
        yield* rules.agent(toolIdentity.agent, "call")
        const first = yield* Effect.forkScoped(call("First"))
        const [one] = yield* ringing
        const second = yield* Effect.forkScoped(
          call(why).pipe(Effect.provideService(RingTool.RingsFor, Duration.millis(200))),
        )
        yield* Effect.sleep("50 millis")
        yield* rules.agent(toolIdentity.agent, choice)
        yield* forms.reply({ id: one!.id, answer: { answer: "ok" } })
        yield* Fiber.join(first)
        return JSON.stringify(yield* Fiber.join(second))
      })

      expect(yield* waitsWhile("off", "Hello?")).toContain("neither calls nor notes")
      expect((yield* metadata)?.[ForYou.metadataKey]).toBeUndefined()

      expect(yield* waitsWhile("notes", "Red or blue?")).toContain("no calls")
      expect((yield* metadata)?.[ForYou.metadataKey]).toMatchObject({ title: "Red or blue?", asks: true })
      expect(yield* forms.list({ sessionID: session.id })).toEqual([])
    }),
  )
})
