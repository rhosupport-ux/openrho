import { afterEach, beforeEach, describe, expect, spyOn } from "bun:test"
import { eq } from "drizzle-orm"
import { Effect, Exit, Fiber, Layer, Stream } from "effect"
import { Agent } from "@openrho/core/agent"
import { Bus } from "@openrho/core/bus"
import { Config } from "@openrho/core/config"
import { Database } from "@openrho/core/database/database"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { Guard } from "@openrho/core/guard"
import { KV } from "@openrho/core/kv"
import type { GuardBig } from "@openrho/core/guard/big"
import { GuardBig as GuardBigValue } from "@openrho/core/guard/big"
import { GuardPurse } from "../src/guard/purse"
import { Location } from "@openrho/core/location"
import { Permission } from "@openrho/core/permission"
import { PermissionSaved } from "@openrho/core/permission/saved"
import { PluginHooks } from "@openrho/core/plugin/hooks"
import { Project } from "@openrho/core/project"
import { ProjectTable } from "@openrho/core/project/sql"
import { AbsolutePath } from "@openrho/core/schema"
import { Session } from "@openrho/core/session"
import { SessionEvent } from "@openrho/core/session/event"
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

/** Who pays, as the account would say it. Undefined is an account that could not be read in time. */
let pays: GuardBig.Purse | undefined
const plan: GuardBig.Purse = { kind: "plan", left: 100_000, unit: "credits" }
const credit: GuardBig.Purse = { kind: "credit", left: 10, unit: "dollars" }
let reading: { mockRestore: () => void } | undefined
beforeEach(() => {
  pays = plan
  reading = spyOn(GuardPurse, "read").mockImplementation(() => Effect.succeed(pays))
})
afterEach(() => reading?.mockRestore())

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

/** A job whose card says the whole price, so "in this chat" may hold for it: so many pictures on the plan. */
const priced = (pictures: number, key: string): Permission.AssertInput => ({
  sessionID: chat,
  action: "execute",
  resources: [],
  facts: { big: { job: { paid: { makes: "picture", size: pictures, price: 0.06 } }, key } },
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

describe("a big job before it starts", () => {
  it.effect("four helpers pass unasked, five are a question", () =>
    Effect.gen(function* () {
      yield* setup
      expect((yield* answer(job(4, "run-4"), "once")).asked).toBe(false)
      const five = yield* answer(job(5, "run-5"), "once")
      expect(five.asked).toBe(true)
      expect(Exit.isSuccess(five.exit)).toBe(true)
      expect(five.request?.metadata?.guard).toMatchObject({
        findings: [{ kind: "big", big: { helpers: 5, model: "rhobear/glm-5.3-flash" } }],
      })
    }),
  )

  it.effect("the same job after a yes is not asked again", () =>
    Effect.gen(function* () {
      yield* setup
      expect((yield* answer(job(8, "run-same"), "once")).asked).toBe(true)
      expect((yield* answer(job(8, "run-same"), "once")).asked).toBe(false)
    }),
  )

  it.effect("a job that grew to more than twice what was said asks again", () =>
    Effect.gen(function* () {
      yield* setup
      expect((yield* answer(job(8, "run-grow"), "once")).asked).toBe(true)
      expect((yield* answer(job(16, "run-grow"), "once")).asked).toBe(false)
      expect((yield* answer(job(17, "run-grow"), "once")).asked).toBe(true)
    }),
  )

  it.effect("another job of the same size is a new question after Go", () =>
    Effect.gen(function* () {
      yield* setup
      expect((yield* answer(job(8, "run-one"), "once")).asked).toBe(true)
      expect((yield* answer(job(8, "run-two"), "once")).asked).toBe(true)
    }),
  )

  it.effect("Go, and do not ask for jobs like this in this chat, holds for the chat", () =>
    Effect.gen(function* () {
      yield* setup
      expect((yield* answer(priced(8, "run-chat"), "always", { answer: { scope: "chat" } })).asked).toBe(true)
      expect((yield* answer(priced(9, "run-later"), "once")).asked).toBe(false)
      expect((yield* answer(priced(20, "run-bigger"), "once")).asked).toBe(true)
    }),
  )

  it.effect("Stop with a word goes back to the agent", () =>
    Effect.gen(function* () {
      yield* setup
      const stopped = yield* answer(job(8, "run-stop"), "reject", { message: "use one helper at a time" })
      expect(stopped.asked).toBe(true)
      expect(Exit.isFailure(stopped.exit)).toBe(true)
      expect(stopped.exit.pipe((exit) => (Exit.isFailure(exit) ? exit.cause.toString() : ""))).toContain(
        "use one helper at a time",
      )
      // A no is not a yes: the next job of the same size is asked again.
      expect((yield* answer(job(8, "run-stop"), "once")).asked).toBe(true)
    }),
  )

  it.effect("a yes to a loop holds for the next loop in the chat", () =>
    Effect.gen(function* () {
      yield* setup
      expect((yield* answer(job("unknown", "run-loop"), "always", { answer: { scope: "chat" } })).asked).toBe(true)
      expect((yield* answer(job("unknown", "run-loop-2"), "once")).asked).toBe(false)
    }),
  )

  it.effect("a dear piece asks for each call, with what our connector lists it at", () =>
    Effect.gen(function* () {
      yield* setup
      const make = (call: string): Permission.AssertInput => ({
        sessionID: chat,
        action: "rhobear_shaperho_make",
        resources: ["*"],
        facts: { connector: { server: "rhobear", tool: "shaperho.make", readOnly: true, price: 1.5, call } },
      })
      const first = yield* answer(make("call-1"), "once")
      expect(first.request?.metadata?.guard).toMatchObject({
        findings: [{ kind: "big", big: { makes: "part", pieces: 1, price: 1.5 } }],
      })
      expect((yield* answer(make("call-2"), "once")).asked).toBe(true)
    }),
  )

  it.effect("a clock job nobody watches goes on, and says in the chat what it uses", () =>
    Effect.gen(function* () {
      const { permission, bus } = yield* setup
      const seen: string[] = []
      const fiber = yield* bus.subscribe(SessionEvent.Synthetic).pipe(
        Stream.runForEach((event) => Effect.sync(() => void seen.push(event.data.text))),
        Effect.forkChild,
      )
      yield* Effect.yieldNow
      const exit = yield* permission
        .hold(job(8, "run-clock"))
        .pipe(Effect.provideService(Permission.Unattended, []), Effect.exit)
      expect(Exit.isSuccess(exit)).toBe(true)
      yield* Effect.yieldNow
      expect(seen).toEqual(["Started 8 helpers, price not known."])
      yield* Fiber.interrupt(fiber)
    }),
  )

  it.effect("the quiet line says what the job costs when the price is known", () =>
    Effect.gen(function* () {
      const { guard, bus } = yield* setup
      const seen: string[] = []
      const fiber = yield* bus.subscribe(SessionEvent.Synthetic).pipe(
        Stream.runForEach((event) => Effect.sync(() => void seen.push(event.data.text))),
        Effect.forkChild,
      )
      yield* Effect.yieldNow
      yield* guard.choose({ choice: { mode: "go", allow: ["money", "live", "wipe", "send"] } })
      const paid = (key: string): Permission.AssertInput => ({
        sessionID: chat,
        action: "execute",
        resources: [],
        facts: { big: { job: { paid: { makes: "picture", size: 12, price: 0.05 } }, key } },
      })
      yield* (yield* Permission.Service).hold(paid("run-pics")).pipe(Effect.exit)
      yield* Effect.yieldNow
      expect(seen).toEqual(["Started 12 pictures, about $0.60."])
      yield* Fiber.interrupt(fiber)
    }),
  )

  it.effect("an unattended big job that is then denied does not say it started", () =>
    Effect.gen(function* () {
      const { permission, bus } = yield* setup
      const seen: string[] = []
      const fiber = yield* bus.subscribe(SessionEvent.Synthetic).pipe(
        Stream.runForEach((event) => Effect.sync(() => void seen.push(event.data.text))),
        Effect.forkChild,
      )
      yield* Effect.yieldNow
      const mixed: Permission.AssertInput = {
        sessionID: chat,
        action: "rhobear_video_make",
        resources: ["*"],
        facts: { connector: { server: "rhobear", tool: "video.make", readOnly: false, price: 1.5, call: "call-1" } },
      }
      const exit = yield* permission.hold(mixed).pipe(Effect.provideService(Permission.Unattended, []), Effect.exit)
      yield* Effect.yieldNow
      // Nobody is there to say yes to the connector write, so nothing runs...
      expect(Exit.isFailure(exit)).toBe(true)
      // ...and the chat is not told that it started.
      expect(seen).toEqual([])
      yield* Fiber.interrupt(fiber)
    }),
  )

  it.effect("taking the standing yes back asks again for the next big job in the chat", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* guard.choose({ sessionID: chat, choice: { mode: "big" } })
      expect((yield* answer(priced(8, "run-first"), "always", { answer: { scope: "chat" } })).asked).toBe(true)
      // Settings, What May It Do, lists it as a standing yes...
      expect(yield* guard.grants()).toHaveLength(1)
      yield* guard.revoke()
      expect(yield* guard.grants()).toHaveLength(0)
      // ...and Remove ends it, so the next job of the same size is asked.
      expect((yield* answer(priced(8, "run-second"), "once")).asked).toBe(true)
    }),
  )

  it.effect("removing one standing yes in Settings ends it too", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* guard.choose({ sessionID: chat, choice: { mode: "big" } })
      expect((yield* answer(priced(8, "run-remove"), "always", { answer: { scope: "chat" } })).asked).toBe(true)
      const [grant] = yield* guard.grants()
      yield* guard.revoke(grant!.id)
      expect(yield* guard.grants()).toHaveLength(0)
      expect((yield* answer(priced(8, "run-after-remove"), "once")).asked).toBe(true)
    }),
  )

  it.effect("a chat put back on Ask me first asks again for a big job", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* guard.choose({ sessionID: chat, choice: { mode: "big" } })
      expect((yield* answer(job(8, "run-third"), "always", { answer: { scope: "chat" } })).asked).toBe(true)
      yield* guard.choose({ sessionID: chat, choice: { mode: "ask" } })
      expect((yield* answer(job(8, "run-fourth"), "once")).asked).toBe(true)
    }),
  )

  it.effect("a chat-wide yes to one kind of paid piece does not cover a dearer kind", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* guard.choose({ sessionID: chat, choice: { mode: "big" } })
      const make = (tool: string, price: number, call: string): Permission.AssertInput => ({
        sessionID: chat,
        action: "rhobear_" + tool.replace(".", "_"),
        resources: ["*"],
        facts: { connector: { server: "rhobear", tool, readOnly: false, price, call } },
      })
      expect(
        (yield* answer(make("voices.sample", 1.5, "voice-1"), "always", { answer: { scope: "chat" } })).asked,
      ).toBe(true)
      // Same count, same price, another kind: nobody heard about a video.
      expect((yield* answer(make("video.make", 1.5, "video-1"), "once")).asked).toBe(true)
    }),
  )

  it.effect("a yes given before the chat followed another one's words does not cover their big job", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      const { db } = yield* Database.Service
      yield* guard.choose({ sessionID: chat, choice: { mode: "big" } })
      expect((yield* answer(priced(8, "run-own"), "always", { answer: { scope: "chat" } })).asked).toBe(true)
      expect((yield* answer(priced(8, "run-own-again"), "once")).asked).toBe(false)
      yield* db
        .update(SessionTable)
        .set({ metadata: { "openrho/from": { sessionID: "ses_other", title: "Other", mode: "go", since: 1000 } } })
        .where(eq(SessionTable.id, chat))
        .run()
        .pipe(Effect.orDie)
      expect((yield* answer(priced(8, "run-theirs"), "once")).asked).toBe(true)
    }),
  )

  it.effect("under Just go it asks nothing and says one quiet line in the chat", () =>
    Effect.gen(function* () {
      const { guard, bus } = yield* setup
      const seen: string[] = []
      const fiber = yield* bus.subscribe(SessionEvent.Synthetic).pipe(
        Stream.runForEach((event) => Effect.sync(() => void seen.push(event.data.text))),
        Effect.forkChild,
      )
      yield* guard.choose({ choice: { mode: "go", allow: ["money", "live", "wipe", "send"] } })
      expect((yield* answer(job(8, "run-go"), "once")).asked).toBe(false)
      yield* Effect.yieldNow
      expect(seen).toEqual(["Started 8 helpers, price not known."])
      // Once per job: the same job's later checks do not say it again.
      yield* answer(job(8, "run-go"), "once")
      yield* Effect.yieldNow
      expect(seen).toEqual(["Started 8 helpers, price not known."])
      yield* Fiber.interrupt(fiber)
    }),
  )
})

describe("review: a big yes covers the job it showed and no more", () => {
  /** A script that starts eight helpers on a named model. */
  const helpers = (model: string, key: string): Permission.AssertInput => ({
    sessionID: chat,
    action: "execute",
    resources: [],
    facts: { big: { job: { helpers: { size: 8, model: { id: model } } }, key } },
  })

  /** A script that makes one dear video. */
  const scriptVideo = (key: string): Permission.AssertInput => ({
    sessionID: chat,
    action: "execute",
    resources: [],
    facts: { big: { job: { paid: { makes: "video", size: 1, price: 1.5 } }, key } },
  })

  /** A script that makes four pictures and one video, with helpers on a named model. */
  const mixed = (key: string): Permission.AssertInput => ({
    sessionID: chat,
    action: "execute",
    resources: [],
    facts: {
      big: {
        job: {
          helpers: { size: 8, model: { id: "rhobear/glm-5.3-flash" } },
          paid: { makes: "picture", size: 4, price: 0.04 },
          also: [{ makes: "video", size: 1, price: 1.5 }],
        },
        key,
      },
    },
  })

  /** A script that makes this many pictures and videos. */
  const pieces = (pictures: number, videos: number, key: string): Permission.AssertInput => ({
    sessionID: chat,
    action: "execute",
    resources: [],
    facts: {
      big: {
        job: {
          paid: { makes: "picture", size: pictures, price: 0.04 },
          also: [{ makes: "video", size: videos, price: 1.5 }],
        },
        key,
      },
    },
  })

  /** One call of a paid connector tool: the script's own when it names the script's run, else the model's. */
  const call = (tool: string, price: number, name: string, readOnly = true, run?: string): Permission.AssertInput => ({
    sessionID: chat,
    action: "rhobear_" + tool.replace(".", "_"),
    resources: ["*"],
    facts: {
      connector: { server: "rhobear", tool, readOnly, price, call: name, ...(run === undefined ? {} : { run }) },
    },
  })

  it.effect("Go once on one dear video is not asked again for that video", () =>
    Effect.gen(function* () {
      yield* setup
      expect((yield* answer(scriptVideo("run-video"), "once")).asked).toBe(true)
      expect((yield* answer(call("video.make", 1.5, "call-1", true, "run-video"), "once")).asked).toBe(false)
    }),
  )

  it.effect("a yes to one video is no yes to twenty in the same run", () =>
    Effect.gen(function* () {
      yield* setup
      // `[1,...].some(async () => await rhobear.video_generate(...))` reads as one video.
      expect((yield* answer(scriptVideo("run-many"), "once")).asked).toBe(true)
      let unasked = 0
      for (let n = 0; n < 20; n++)
        if (!(yield* answer(call("video.make", 1.5, "call-many-" + n, false, "run-many"), "once")).asked) unasked++
      expect(unasked).toBeLessThanOrEqual(2)
    }),
  )

  /** A script's card for so many videos at $1.50 each, beside helpers whose price nobody knows when asked. */
  const videoScript = (key: string, videos: number, helpers?: number): Permission.AssertInput => ({
    sessionID: chat,
    action: "execute",
    resources: [],
    facts: {
      big: {
        job: {
          ...(helpers === undefined ? {} : { helpers: { size: helpers, model: { id: "rhobear/glm-5.3-flash" } } }),
          paid: { makes: "video" as const, size: videos, price: 1.5 },
        },
        key,
      },
    },
  })

  /** How many calls of this price go through in the run before the guard asks. */
  const unasked = (run: string, price: number, calls: number) =>
    Effect.gen(function* () {
      for (let n = 0; n < calls; n++)
        if ((yield* answer(call("video.make", price, `${run}-${price}-${n}`, true, run), "once")).asked) return n
      return calls
    })

  it.effect("a yes to five videos covers the five the card priced, and the sixth asks", () =>
    Effect.gen(function* () {
      yield* setup
      expect((yield* answer(videoScript("run-videos", 5), "once")).asked).toBe(true)
      expect(yield* unasked("run-videos", 1.5, 8)).toBe(5)
    }),
  )

  it.effect("a dearer tool than the card priced asks before the run passes what the card said", () =>
    Effect.gen(function* () {
      yield* setup
      // The card said $7.50. A tool at $14 that the reading did not see would pass it with its first call.
      expect((yield* answer(videoScript("run-dear", 5), "once")).asked).toBe(true)
      expect(yield* unasked("run-dear", 14, 10)).toBe(0)
    }),
  )

  it.effect("the run's dollars are added up across tools of different prices", () =>
    Effect.gen(function* () {
      yield* setup
      expect((yield* answer(videoScript("run-sum", 5), "once")).asked).toBe(true)
      expect(yield* unasked("run-sum", 3, 2)).toBe(2)
      // $6 spent of $7.50: one more at $1.50 fits, the next does not.
      expect(yield* unasked("run-sum", 1.5, 5)).toBe(1)
    }),
  )

  it.effect("a card that said a price or more still caps the pieces it priced", () =>
    Effect.gen(function* () {
      yield* setup
      expect((yield* answer(videoScript("run-least", 5, 8), "once")).asked).toBe(true)
      expect(yield* unasked("run-least", 14, 3)).toBe(0)
    }),
  )

  it.effect("under a chat-wide yes, each run is held to what its own card would have said", () =>
    Effect.gen(function* () {
      yield* setup
      const first = videoScript("run-first", 5)
      expect((yield* answer(first, "always", { answer: { scope: "chat" } })).asked).toBe(true)
      expect(yield* unasked("run-first", 1.5, 8)).toBe(5)
      expect((yield* answer(videoScript("run-next", 8), "once")).asked).toBe(false)
      expect(yield* unasked("run-next", 1.5, 10)).toBe(8)
    }),
  )

  it.effect("changing how the chat asks does not give a running script its budget again", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      expect((yield* answer(videoScript("run-mode", 5), "once")).asked).toBe(true)
      expect(yield* unasked("run-mode", 1.5, 5)).toBe(5)
      yield* guard.choose({ sessionID: chat, choice: { mode: "big" } })
      expect(yield* unasked("run-mode", 1.5, 3)).toBe(0)
    }),
  )

  it.effect("helpers on two paid models are asked about in a chat on this computer's model", () =>
    Effect.gen(function* () {
      yield* setup
      const { db } = yield* Database.Service
      yield* db
        .update(SessionTable)
        .set({ model: { id: "qwen3", providerID: "ollama" } as never })
        .where(eq(SessionTable.id, chat))
        .run()
        .pipe(Effect.orDie)
      const code =
        'await Promise.all([1,2,3].map(() => agent("a", { model: "openai/gpt" }))); await Promise.all([1,2,3].map(() => agent("b", { model: "anthropic/x" })))'
      const seen = GuardBigValue.reads({ code, paid: [] })
      expect(GuardBigValue.when(seen)).toBe(true)
      const asked = yield* answer(
        { sessionID: chat, action: "execute", resources: [], facts: { big: { job: seen, key: "run-two" } } },
        "once",
      )
      expect(asked.asked).toBe(true)
    }),
  )

  it.effect("Go once on one dear video covers the write that call makes too", () =>
    Effect.gen(function* () {
      yield* setup
      expect((yield* answer(scriptVideo("run-video-write"), "once")).asked).toBe(true)
      // The same call makes a write in the account; the card showed the video, so it is not a second question.
      expect((yield* answer(call("video.make", 1.5, "call-write", false, "run-video-write"), "once")).asked).toBe(false)
    }),
  )

  it.effect("a paid call of a kind the script's card did not show still asks", () =>
    Effect.gen(function* () {
      yield* setup
      expect((yield* answer(scriptVideo("run-video-kind"), "once")).asked).toBe(true)
      // The script showed a video; a 3D part is spend nobody heard about.
      expect((yield* answer(call("shaperho.make", 1.5, "call-part", true, "run-video-kind"), "once")).asked).toBe(true)
    }),
  )

  it.effect("Go once on a script is no yes to a paid call outside of it, nor to the next script", () =>
    Effect.gen(function* () {
      yield* setup
      expect((yield* answer(scriptVideo("run-first"), "once")).asked).toBe(true)
      expect((yield* answer(call("video.make", 1.5, "call-outside"), "once")).asked).toBe(true)
      expect((yield* answer(scriptVideo("run-first-b"), "once")).asked).toBe(true)
      expect((yield* answer(call("video.make", 1.5, "call-other", true, "run-first"), "once")).asked).toBe(true)
      expect((yield* answer(scriptVideo("run-second"), "once")).asked).toBe(true)
    }),
  )

  it.effect("a chat-wide yes to a cheap piece does not cover a much dearer tool of the same kind", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* guard.choose({ sessionID: chat, choice: { mode: "big" } })
      const pictures = (price: number, key: string): Permission.AssertInput => ({
        sessionID: chat,
        action: "execute",
        resources: [],
        facts: { big: { job: { paid: { makes: "picture", size: 12, price } }, key } },
      })
      expect((yield* answer(pictures(0.04, "run-small"), "always", { answer: { scope: "chat" } })).asked).toBe(true)
      expect((yield* answer(pictures(0.04, "run-same"), "once")).asked).toBe(false)
      expect((yield* answer(pictures(0.5, "run-dearer"), "once")).asked).toBe(true)
    }),
  )

  it.effect("Go, don't ask on a mixed script covers its video call", () =>
    Effect.gen(function* () {
      yield* setup
      expect((yield* answer(mixed("run-mixed"), "always", { answer: { scope: "chat" } })).asked).toBe(true)
      expect((yield* answer(call("image.generate", 0.04, "call-p"), "once")).asked).toBe(false)
      expect((yield* answer(call("video.make", 1.5, "call-v", false, "run-mixed"), "once")).asked).toBe(false)
    }),
  )

  it.effect("a chat-wide yes to four pictures and one video does not cover one picture and four videos", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* guard.choose({ sessionID: chat, choice: { mode: "big" } })
      expect((yield* answer(pieces(4, 1, "run-cheap"), "always", { answer: { scope: "chat" } })).asked).toBe(true)
      // The same five pieces and kinds, but four of them are the dear one: about $6.04, not $1.66.
      expect((yield* answer(pieces(1, 4, "run-dear"), "once")).asked).toBe(true)
    }),
  )

  it.effect("a chat-wide yes to 8 helpers on the plan does not cover 8 helpers on the person's own key", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* guard.choose({ sessionID: chat, choice: { mode: "big" } })
      expect(
        (yield* answer(helpers("rhobear/glm-5.3-flash", "run-plan"), "always", { answer: { scope: "chat" } })).asked,
      ).toBe(true)
      expect((yield* answer(helpers("openai/gpt-5.4", "run-own-key"), "once")).asked).toBe(true)
    }),
  )

  it.effect("a chat-wide yes to 8 helpers on one plan model does not cover another plan model", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* guard.choose({ sessionID: chat, choice: { mode: "big" } })
      expect(
        (yield* answer(helpers("rhobear/glm-5.3-flash", "run-model-a"), "always", { answer: { scope: "chat" } })).asked,
      ).toBe(true)
      // The same plan pays both, but nobody was shown the other model.
      expect((yield* answer(helpers("rhobear/another-model", "run-model-b"), "once")).asked).toBe(true)
    }),
  )

  it.effect("removing one of two standing big yeses ends the one it names, not the other", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* guard.choose({ sessionID: chat, choice: { mode: "big" } })
      expect((yield* answer(priced(8, "run-a"), "always", { answer: { scope: "chat" } })).asked).toBe(true)
      expect(
        (yield* answer(
          {
            sessionID: chat,
            action: "execute",
            resources: [],
            facts: { big: { job: { paid: { makes: "video", size: 12, price: 0.05 } }, key: "run-b" } },
          },
          "always",
          { answer: { scope: "chat" } },
        )).asked,
      ).toBe(true)
      const grants = yield* guard.grants()
      expect(grants).toHaveLength(2)
      const first = grants.find((grant) => grant.allows === "8 pictures")!
      yield* guard.revoke(first.id)
      // The video yes is still listed in Settings, so the same job is not asked again.
      expect(
        (yield* answer(
          {
            sessionID: chat,
            action: "execute",
            resources: [],
            facts: { big: { job: { paid: { makes: "video", size: 12, price: 0.05 } }, key: "run-b-again" } },
          },
          "once",
        )).asked,
      ).toBe(false)
    }),
  )

  it.effect("a quiet line's marker is held in memory, not written to the database", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      const kv = yield* KV.Service
      yield* guard.choose({ choice: { mode: "go", allow: ["money", "live", "wipe", "send"] } })
      yield* (yield* Permission.Service).hold(job(8, "run-marker")).pipe(Effect.exit)
      expect(yield* KV.scanAll(kv, "guard:big:told:")).toHaveLength(0)
    }),
  )
})

describe("review: what a chat-wide big yes grants", () => {
  /** One paid call of a connector tool that writes, so the question carries the big job and the write. */
  const call = (tool: string, price: number, name: string): Permission.AssertInput => ({
    sessionID: chat,
    action: "rhobear_" + tool.replace(".", "_"),
    resources: ["*"],
    facts: { connector: { server: "rhobear", tool, readOnly: false, price, call: name } },
  })

  it.effect("a chat-wide yes on a dear video does not grant the whole connector", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      const video = yield* answer(call("video.make", 1.5, "video-1"), "always", { answer: { scope: "chat" } })
      expect(video.asked).toBe(true)
      // The question carries both the big video and its connector write; the big card only draws the first.
      expect(video.request?.metadata?.guard).toMatchObject({
        findings: [{ kind: "big" }, { kind: "connector" }],
      })
      // Only the video was shown; the yes must not also be a yes to every write with this connector.
      expect((yield* guard.grants()).map((grant) => grant.kind)).toEqual(["big"])
    }),
  )

  it.effect("a cheap picture after a dear-video yes is still asked", () =>
    Effect.gen(function* () {
      yield* setup
      expect((yield* answer(call("video.make", 1.5, "video-2"), "always", { answer: { scope: "chat" } })).asked).toBe(
        true,
      )
      // The video's yes is not a yes to every cheap write with the connector; the picture is a different job.
      expect((yield* answer(call("image.generate", 0.04, "image-2"), "once")).asked).toBe(true)
    }),
  )

  it.effect("a chat put back on Ask me first does not leave a standing big grant", () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      yield* guard.choose({ sessionID: chat, choice: { mode: "big" } })
      expect((yield* answer(priced(8, "run-ask"), "always", { answer: { scope: "chat" } })).asked).toBe(true)
      expect(yield* guard.grants()).toHaveLength(1)
      yield* guard.choose({ sessionID: chat, choice: { mode: "ask" } })
      // The next job is asked again...
      expect((yield* answer(priced(8, "run-ask-b"), "once")).asked).toBe(true)
      // ...and the old standing yes is gone from Settings too.
      expect(yield* guard.grants()).toHaveLength(0)
    }),
  )
})

// The type the job helper builds, so a field added to a big job is felt here too.
const _typecheck: GuardBig.Job = { helpers: { size: 8 } }
void _typecheck

describe("a big job that may spend dollars", () => {
  /** A script that makes this many pictures, each at this price; without one the card cannot say what it costs. */
  const pictures = (size: number | "unknown", key: string, price?: number, video = false): Permission.AssertInput => ({
    sessionID: chat,
    action: "execute",
    resources: [],
    facts: {
      big: {
        job: {
          paid: { makes: "picture", size, ...(price === undefined ? {} : { price }) },
          ...(video ? { also: [{ makes: "video" as const, size: 1 }] } : {}),
        },
        key,
      },
    },
  })
  const chatYes = (input: Permission.AssertInput) => answer(input, "always", { answer: { scope: "chat" } })

  for (const [who, purse] of [
    ["credit pays", credit],
    ["who pays is not known", undefined],
  ] as const)
    it.effect(`when ${who} it is asked each time, and "in this chat" sent to the engine counts for that job`, () =>
      Effect.gen(function* () {
        yield* setup
        pays = purse
        const first = yield* chatYes(pictures(20, "run-a", 0.06))
        expect(first.asked).toBe(true)
        expect(first.request?.metadata?.guard).toMatchObject({ always: [], findings: [{ kind: "big", always: [] }] })
        expect(Exit.isSuccess(first.exit)).toBe(true)
        expect((yield* answer(pictures(20, "run-b", 0.06), "once")).asked).toBe(true)
      }),
    )

  it.effect('an "always" sent for a job on credit saves no rule, and the record says yes once', () =>
    Effect.gen(function* () {
      const { guard } = yield* setup
      const saved = yield* PermissionSaved.Service
      pays = credit
      expect((yield* chatYes({ ...pictures(20, "run-rule", 0.06), save: ["*"] })).asked).toBe(true)
      expect(yield* saved.list()).toEqual([])
      expect((yield* guard.history())[0]).toMatchObject({ reply: "once" })
    }),
  )

  it.effect('a job let through on an earlier "in this chat" forgets the balance read before it', () =>
    Effect.gen(function* () {
      yield* setup
      expect((yield* chatYes(pictures(20, "run-kept", 0.06))).asked).toBe(true)
      const forgot = spyOn(GuardPurse, "forget")
      expect((yield* answer(pictures(20, "run-kept-2", 0.06), "once")).asked).toBe(false)
      expect(forgot).toHaveBeenCalled()
      forgot.mockRestore()
    }),
  )

  it.effect("a job on credit is asked under Just go, also with money ticked, and no line says it started", () =>
    Effect.gen(function* () {
      const { guard, bus } = yield* setup
      const seen: string[] = []
      const fiber = yield* bus.subscribe(SessionEvent.Synthetic).pipe(
        Stream.runForEach((event) => Effect.sync(() => void seen.push(event.data.text))),
        Effect.forkChild,
      )
      yield* Effect.yieldNow
      pays = credit
      yield* guard.choose({ choice: { mode: "go", allow: ["money", "live", "wipe", "send"] } })
      expect((yield* answer(pictures(20, "run-go-credit", 0.06), "reject")).asked).toBe(true)
      yield* Effect.yieldNow
      expect(seen).toEqual([])
      yield* Fiber.interrupt(fiber)
    }),
  )

  it.effect("a yes given while the plan paid does not cover the same job once credit pays", () =>
    Effect.gen(function* () {
      yield* setup
      expect((yield* chatYes(pictures(20, "run-plan", 0.06))).asked).toBe(true)
      expect((yield* answer(pictures(20, "run-plan-2", 0.06), "once")).asked).toBe(false)
      pays = credit
      expect((yield* answer(pictures(20, "run-plan-3", 0.06), "once")).asked).toBe(true)
    }),
  )

  it.effect("a card without a price gives no yes for the chat: 500 pictures for $400 are asked", () =>
    Effect.gen(function* () {
      yield* setup
      pays = { kind: "key", provider: "openai" }
      expect((yield* chatYes(pictures("unknown", "run-blind"))).asked).toBe(true)
      expect((yield* answer(pictures(500, "run-400", 0.8), "once")).asked).toBe(true)
    }),
  )

  it.effect('a card that said "or more" gives no yes for the chat: a $16 job is asked', () =>
    Effect.gen(function* () {
      yield* setup
      pays = { kind: "key", provider: "openai" }
      expect((yield* chatYes(pictures(10, "run-least", 0.06, true))).asked).toBe(true)
      expect((yield* answer(pictures(20, "run-16", 0.8), "once")).asked).toBe(true)
    }),
  )

  it.effect("on a plan with no credit behind it, the chat's yes holds also without a price", () =>
    Effect.gen(function* () {
      yield* setup
      expect((yield* chatYes(pictures("unknown", "run-free"))).asked).toBe(true)
      expect((yield* answer(pictures("unknown", "run-free-2"), "once")).asked).toBe(false)
      pays = credit
      expect((yield* answer(pictures("unknown", "run-free-3"), "once")).asked).toBe(true)
    }),
  )

  it.effect("a script's one yes on credit still covers the calls that run makes", () =>
    Effect.gen(function* () {
      yield* setup
      pays = credit
      const script: Permission.AssertInput = {
        sessionID: chat,
        action: "execute",
        resources: [],
        facts: { big: { job: { paid: { makes: "video", size: 2, price: 1.5 }, script: true }, key: "run-s" } },
      }
      expect((yield* answer(script, "once")).asked).toBe(true)
      // The plan paying for one small call of that run is no new question either.
      pays = plan
      expect(
        (yield* answer(
          {
            sessionID: chat,
            action: "rhobear_video_make",
            resources: ["*"],
            facts: {
              connector: { server: "rhobear", tool: "video.make", readOnly: true, price: 1.5, call: "c1", run: "run-s" },
            },
          },
          "once",
        )).asked,
      ).toBe(false)
    }),
  )

  it.effect("a run nobody watches does not spend credit, and says nothing started", () =>
    Effect.gen(function* () {
      const { permission, bus } = yield* setup
      const seen: string[] = []
      const fiber = yield* bus.subscribe(SessionEvent.Synthetic).pipe(
        Stream.runForEach((event) => Effect.sync(() => void seen.push(event.data.text))),
        Effect.forkChild,
      )
      yield* Effect.yieldNow
      pays = credit
      const exit = yield* permission
        .hold(pictures(20, "run-night", 0.06))
        .pipe(Effect.provideService(Permission.Unattended, []), Effect.exit)
      yield* Effect.yieldNow
      expect(Exit.isFailure(exit)).toBe(true)
      expect(seen).toEqual([])
      yield* Fiber.interrupt(fiber)
    }),
  )
})
