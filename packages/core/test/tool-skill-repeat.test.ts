import fs from "node:fs/promises"
import path from "node:path"
import { describe, expect } from "bun:test"
import { DateTime, Effect, Exit, Layer } from "effect"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { Form } from "@openrho/core/form"
import { Location } from "@openrho/core/location"
import { Permission } from "@openrho/core/permission"
import { SessionMemory } from "@openrho/core/rho/memory"
import { MemoryStore } from "@openrho/core/rho/memory/store.bun"
import { AbsolutePath } from "@openrho/core/schema"
import { Session } from "@openrho/core/session"
import { NotFoundError } from "@openrho/core/session/error"
import { SessionMessage } from "@openrho/core/session/message"
import { Tool } from "@openrho/core/tool"
import { SkillRepeatTool } from "@openrho/core/tool/plugin/skill-repeat"
import { makeLocationNode } from "@openrho/util/effect/app-node"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { FSUtil } from "@openrho/util/fs-util"
import { Global } from "@openrho/util/global"
import { location } from "./fixture/location"
import { tmpdir } from "./fixture/tmpdir"
import { it } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { executeTool, registerToolPlugin, toolDefinitions, toolIdentity, toolNodeReplacements } from "./lib/tool"

const words = "Always run the tests before you push"
const now = Session.ID.make("ses_now")
const day = (date: number) => Date.UTC(2026, 11, date, 18)

type Turn = {
  role?: "user" | "assistant" | "synthetic" | "idle"
  text: string
  at: number
  clock?: boolean
  metadata?: Record<string, unknown>
  /** How an answer finished; it ended the turn unless said otherwise. */
  finish?: string
  /** A tool part on the answer: a local one carries the turn on, a hosted one does not. */
  tool?: "local" | "hosted"
  /** The error on a failed answer. */
  error?: string
  /** A retry the engine waits on before the answer is final. */
  retry?: boolean
}
type Chat = {
  id: string
  turns: readonly Turn[]
  parent?: string
  forkOf?: string
  /** When the branch was made: what it holds from before that is a copy. Later than every turn unless said. */
  forkedAt?: number
  metadata?: Record<string, unknown>
}

const chat = (id: string, date: number, text = `No. ${words}, please.`): Chat => ({
  id,
  turns: [{ text, at: day(date) }],
})

const setup = (chats: readonly Chat[], root: string, answer: Form.TerminalState, denied = false, asker = "") =>
  Effect.gen(function* () {
    const asked: Form.CreateInput[] = []
    const asserts: string[] = []
    const store = MemoryStore.open(path.join(root, "data"))
    for (const item of chats)
      store.index({
        id: item.id,
        projectKey: "shop",
        project: "/work/shop",
        started: item.turns[0].at,
        updated: item.turns[0].at,
        topic: item.id,
        turns: item.turns.map((turn) => ({
          role: turn.role === "assistant" ? "assistant" : "user",
          at: turn.at,
          text: turn.text,
        })),
      })
    // A chat the test says nothing about is one the person has just written in.
    const find = (id: string): Chat | undefined =>
      chats.find((item) => item.id === id) ??
      (id === "ses_now" ? { id, turns: [{ text: "Go on", at: day(21) }] } : undefined)
    const unused = () => Effect.die("unused")
    const sessions = Layer.mock(Session.Service, {
      revert: { stage: unused, clear: unused, commit: unused },
      get: (id) => {
        const found = find(id)
        if (!found) return Effect.fail(new NotFoundError({ sessionID: id }))
        const fork = found.forkOf
          ? { sessionID: found.forkOf, boundary: { type: "through", messageID: "msg_x" } }
          : undefined
        const time = { created: DateTime.makeUnsafe(found.forkedAt ?? day(30)) }
        return Effect.succeed({
          id,
          parentID: found.parent,
          fork,
          time,
          metadata: found.metadata,
        } as unknown as Session.Info)
      },
      // As the real one: of one type when asked, and the newest first when only some are asked for.
      messages: (input) =>
        Effect.succeed(
          (find(input.sessionID)?.turns ?? [])
            .map((turn, index) => ({ turn, index }))
            .filter(({ turn }) => !input.type || (turn.role ?? "user") === input.type)
            .toSorted((a, b) => (input.limit ? b.index - a.index : 0))
            .slice(0, input.limit)
            .map(({ turn, index }) => {
              const base = {
                id: SessionMessage.ID.make(`msg_${input.sessionID}_${index}`),
                time: { created: DateTime.makeUnsafe(turn.at) },
              }
              if (turn.role === "assistant")
                return {
                  ...base,
                  type: "assistant",
                  content: turn.tool
                    ? [
                        {
                          type: "tool",
                          id: `call_${index}`,
                          name: "echo",
                          executed: turn.tool === "hosted",
                          state: { status: "completed", input: {}, content: [{ type: "text", text: "ok" }] },
                          time: { created: DateTime.makeUnsafe(turn.at) },
                        },
                      ]
                    : [{ type: "text", text: turn.text }],
                  finish: turn.finish ?? "stop",
                  ...(turn.error === undefined ? {} : { error: { type: "unknown", message: turn.error } }),
                  ...(turn.retry
                    ? {
                        retry: {
                          attempt: 1,
                          at: DateTime.makeUnsafe(turn.at),
                          error: { type: "unknown", message: "again" },
                        },
                      }
                    : {}),
                } as never
              if (turn.role === "synthetic")
                return { ...base, type: "synthetic", text: turn.text, metadata: turn.metadata } as never
              if (turn.role === "idle")
                return { ...base, type: "idle", outcome: turn.text as "succeeded" | "failed" | "interrupted" } as never
              return SessionMessage.User.make({
                ...base,
                type: "user",
                text: turn.text,
                ...(turn.clock ? { metadata: { automation: { id: "aut_1" } } } : {}),
                ...(turn.metadata ? { metadata: turn.metadata } : {}),
              })
            }),
        ),
    })
    const memory = Layer.mock(SessionMemory.Service, {
      store,
      enabled: Effect.sync(store.enabled),
      owner: () => Effect.succeed(asker),
    })
    const form = Layer.mock(Form.Service, {
      ask: (input) =>
        Effect.sync(() => {
          asked.push(input)
          return answer
        }),
    })
    const kept = path.join(root, "kept.json")
    const read = Effect.promise(() => fs.readFile(kept, "utf8").then(JSON.parse, () => ({})))
    const storage = {
      get: (key: string) => read.pipe(Effect.map((data) => data[key])),
      set: (key: string, value: unknown) =>
        read.pipe(
          Effect.flatMap((data) => Effect.promise(() => fs.writeFile(kept, JSON.stringify({ ...data, [key]: value })))),
        ),
      remove: () => Effect.die("unused"),
      scan: () => Effect.die("unused"),
    }
    const node = makeLocationNode({
      name: "test/skill-repeat-plugin",
      layer: Layer.effectDiscard(registerToolPlugin(SkillRepeatTool.Plugin, { storage })),
      deps: [
        Tool.node,
        Permission.node,
        Form.node,
        Session.node,
        SessionMemory.node,
        Location.node,
        FSUtil.node,
        Global.node,
      ],
    })
    const directory = AbsolutePath.make(root)
    const layer = AppNodeBuilder.build(LayerNode.group([Tool.node, node]), [
      ...toolNodeReplacements(
        permissionLayer({
          assert: (input) =>
            Effect.sync(() => void asserts.push(input.action)).pipe(
              Effect.andThen(
                denied
                  ? Effect.fail(
                      new Permission.BlockedError({ rules: [], permission: input.action, resources: input.resources }),
                    )
                  : Effect.void,
              ),
            ),
        }),
      ),
      Form.node.replace(form),
      Session.node.replace(sessions),
      SessionMemory.node.replace(memory),
      Location.node.replace(Layer.succeed(Location.Service, Location.Service.of(location({ directory })))),
      Global.node.replace(Global.layerWith({ config: path.join(root, "config"), data: path.join(root, "data") })),
    ])
    const offer = (
      seen: readonly { note: string; words: string }[],
      text = `${words}. Every time.`,
      name = "Run the tests before you push",
    ) =>
      Effect.gen(function* () {
        const registry = yield* Tool.Service
        return yield* executeTool(registry, {
          sessionID: now,
          ...toolIdentity,
          call: {
            type: "tool-call",
            id: "call-repeat",
            name: SkillRepeatTool.name,
            input: { name, text, seen },
          },
        })
      }).pipe(Effect.provide(layer), Effect.scoped)
    const skills = Effect.promise(() => fs.readdir(path.join(root, "config", "skills")).catch(() => [] as string[]))
    const skill = Effect.promise(() =>
      fs.readFile(path.join(root, "config", "skills", "run-the-tests-before-you-push", "SKILL.md"), "utf8"),
    )
    return {
      asserts,
      asked,
      store,
      offer,
      skills,
      skill,
      layer,
    }
  })

const temp = Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-skill-repeat-"))).pipe(
  Effect.map((dir) => dir.path),
)
const answered = (value: string): Form.TerminalState => ({ status: "answered", answer: { q0: value } })
const yes = answered(SkillRepeatTool.YES)
const two = [
  { note: "openrho:ses_one", words },
  { note: "openrho:ses_two", words },
]
const chats = [chat("ses_one", 5), chat("ses_two", 9), chat("ses_now", 20)]

describe("skill_from_repeats", () => {
  it.live("does not take what the person said to another agent", () =>
    Effect.gen(function* () {
      const test = yield* setup(chats, yield* temp, yes, false, "duke")
      const result = yield* test.offer(two)
      expect(JSON.stringify(result)).toContain("did not write these words")
      expect(test.asked).toEqual([])
    }),
  )

  it.live("saves the skill after a yes, and the card shows the days, the words and all of the skill", () =>
    Effect.gen(function* () {
      const test = yield* setup(chats, yield* temp, yes)
      expect((yield* test.offer(two)).status).toBe("completed")
      const file = yield* test.skill
      expect(file).toContain('name: "Run the tests before you push"')
      expect(file).toContain("Every time.")
      expect(test.asked).toHaveLength(1)
      const card = JSON.stringify(test.asked[0])
      // The card names the day where it is, so the test asks the same way.
      const date = new Intl.DateTimeFormat("en", { month: "short", day: "numeric" })
      for (const part of [date.format(day(5)), date.format(day(9)), words, "Every time.", "2 earlier chats"])
        expect(card).toContain(part)
      expect(test.asked[0].metadata?.kind).toBe("question")
    }),
  )

  it.live("finds words far down a long message, and does not mind capitals, line ends or curly quotes", () =>
    Effect.gen(function* () {
      const long = "x ".repeat(590) + "Don’t ever\npush without the TESTS"
      const test = yield* setup([chat("ses_one", 5, long), chat("ses_two", 9, long)], yield* temp, yes)
      const said = "don't ever push without the tests"
      const result = yield* test.offer([
        { note: "openrho:ses_one", words: said },
        { note: "ses_two", words: said },
      ])
      expect(result.status).toBe("completed")
      expect(yield* test.skills).toHaveLength(1)
    }),
  )

  const now = { text: "Ship it", at: day(20) }
  const refused: [string, readonly Chat[], readonly { note: string; words: string }[]][] = [
    [
      "words only the agent wrote",
      [
        { id: "ses_one", turns: [{ role: "assistant", text: words, at: day(5) }] },
        { id: "ses_two", turns: [{ role: "assistant", text: words, at: day(9) }] },
      ],
      two,
    ],
    ["the same chat twice", chats, [two[0], two[0]]],
    ["the running chat counted in", chats, [two[0], { note: "openrho:ses_now", words }]],
    ["a chat the memory does not have", chats, [two[0], { note: "openrho:ses_gone", words }]],
    ["words nobody said", chats, [two[0], { note: "openrho:ses_two", words: "Never run the tests again" }]],
    ["words too short to mean anything", chats, two.map((item) => ({ ...item, words: "No." }))],
    ["a task an agent gave to its helper", [chats[0], { ...chats[1], parent: "ses_one" }], two],
    ["a message a timer sent", [chats[0], { id: "ses_two", turns: [{ text: words, at: day(9), clock: true }] }], two],
    ["one saying copied into a branch of the chat", [chats[0], { ...chats[0], id: "ses_two" }], two],
    ["the running chat is a helper's", [...chats.slice(0, 2), { id: "ses_now", parent: "ses_one", turns: [now] }], two],
    [
      "the running turn comes from a clock",
      [...chats.slice(0, 2), { id: "ses_now", turns: [{ ...now, clock: true }] }],
      two,
    ],
  ]
  for (const [title, have, seen] of refused)
    it.live(`refuses without asking: ${title}`, () =>
      Effect.gen(function* () {
        const test = yield* setup(have, yield* temp, yes)
        const result = yield* test.offer(seen)
        expect(result.status).toBe("error")
        expect(result.error?.message).toMatch(/the person/i)
        expect(test.asked).toHaveLength(0)
        expect(yield* test.skills).toEqual([])
      }),
    )

  const kept: [string, Form.TerminalState][] = [
    ["not now", answered(SkillRepeatTool.LATER)],
    ["own words", answered("Only for the shop")],
  ]
  for (const [title, answer] of kept)
    it.live(`saves nothing: ${title}`, () =>
      Effect.gen(function* () {
        const test = yield* setup(chats, yield* temp, answer)
        const result = yield* test.offer(two)
        expect(result.status).toBe("completed")
        expect(yield* test.skills).toEqual([])
        if (title === "own words") expect(JSON.stringify(result.content)).toContain("Only for the shop")
      }),
    )

  it.live("a lesson the person never wants asked again stays refused after a restart", () =>
    Effect.gen(function* () {
      const root = yield* temp
      yield* (yield* setup(chats, root, answered(SkillRepeatTool.NEVER))).offer(two)
      const again = yield* setup([...chats, chat("ses_three", 12)], root, yes)
      expect((yield* again.offer(two)).status).toBe("error")
      expect((yield* again.offer([two[1], { note: "openrho:ses_three", words }])).status).toBe("error")
      expect(again.asked).toHaveLength(0)
      expect(yield* again.skills).toEqual([])
    }),
  )

  it.live("ends the step when the card is closed, and saves nothing", () =>
    Effect.gen(function* () {
      const test = yield* setup(chats, yield* temp, { status: "cancelled" })
      expect(Exit.isFailure(yield* Effect.exit(test.offer(two)))).toBe(true)
      expect(yield* test.skills).toEqual([])
    }),
  )

  it.live("stays refused when the same words come back in two new chats", () =>
    Effect.gen(function* () {
      const root = yield* temp
      yield* (yield* setup(chats, root, answered(SkillRepeatTool.NEVER))).offer(two)
      const again = yield* setup([...chats, chat("ses_three", 12), chat("ses_four", 14)], root, yes)
      const result = yield* again.offer([
        { note: "openrho:ses_three", words },
        { note: "openrho:ses_four", words },
      ])
      expect(result.status).toBe("error")
      expect(again.asked).toHaveLength(0)
    }),
  )

  // The memory's daily maintenance chat: its "person" is the engine, quoting both sides of other chats.
  const maintenance = {
    metadata: { homeMemoryMaintenance: true },
    turns: [{ text: `Nobody is watching.\nassistant: ${words}.`, at: day(20) }],
  }

  it.live("does not count the maintenance chat as the person's words", () =>
    Effect.gen(function* () {
      const test = yield* setup([...chats, { id: "ses_maint", ...maintenance }], yield* temp, yes)
      const result = yield* test.offer([two[0], { note: "openrho:ses_maint", words }])
      expect(result.status).toBe("error")
      expect(test.asked).toHaveLength(0)
    }),
  )

  it.live("puts no card in the maintenance chat", () =>
    Effect.gen(function* () {
      const test = yield* setup([...chats.slice(0, 2), { id: "ses_now", ...maintenance }], yield* temp, yes)
      expect((yield* test.offer(two)).status).toBe("error")
      expect(test.asked).toHaveLength(0)
    }),
  )

  it.live("does not count a branch of the running chat as an earlier chat", () =>
    Effect.gen(function* () {
      const turns = [{ text: `No. ${words}, please.`, at: day(20) }]
      const test = yield* setup(
        [...chats.slice(0, 2), { id: "ses_now", turns }, { id: "ses_fork", forkOf: "ses_now", turns }],
        yield* temp,
        yes,
      )
      const result = yield* test.offer([two[0], { note: "openrho:ses_fork", words }])
      expect(result.status).toBe("error")
      expect(test.asked).toHaveLength(0)
    }),
  )

  const letter = { "openrho/from": { sessionID: "ses_one", title: "Shop" } }
  const goal = { source: "goal", goalID: "goal_1" }
  const byNobody: [string, Record<string, unknown>][] = [
    ["a letter from another chat", letter],
    ["a goal's kickoff", goal],
  ]
  it.live("does not count the agent's question above an answer, and does count the answer", () =>
    Effect.gen(function* () {
      const metadata = { "openrho/answers": ["que_1"] }
      const asked = { id: "ses_two", turns: [{ text: `> ${words}?\n\nNot on a Friday`, at: day(9), metadata }] }
      const quoted = yield* setup([chats[0], asked], yield* temp, yes)
      expect((yield* quoted.offer(two)).status).toBe("error")
      expect(quoted.asked).toHaveLength(0)

      const said = { id: "ses_two", turns: [{ text: `> When do I push?\n\n${words}`, at: day(9), metadata }] }
      const own = yield* setup([chats[0], said], yield* temp, yes)
      yield* own.offer(two)
      expect(own.asked).toHaveLength(1)
    }),
  )

  for (const [title, metadata] of byNobody) {
    it.live(`does not count ${title} as the person's words`, () =>
      Effect.gen(function* () {
        const sent = { id: "ses_two", turns: [{ text: words, at: day(9), metadata }] }
        const test = yield* setup([chats[0], sent], yield* temp, yes)
        expect((yield* test.offer(two)).status).toBe("error")
        expect(test.asked).toHaveLength(0)
      }),
    )

    it.live(`puts no card in a turn woken by ${title}`, () =>
      Effect.gen(function* () {
        const running = { id: "ses_now", turns: [{ text: "Ship it", at: day(20), metadata }] }
        const test = yield* setup([...chats.slice(0, 2), running], yield* temp, yes)
        expect((yield* test.offer(two)).status).toBe("error")
        expect(test.asked).toHaveLength(0)
      }),
    )
  }

  it.live("puts no card in a turn the goal loop carried on by itself", () =>
    Effect.gen(function* () {
      const turns: Turn[] = [
        { text: "Ship it", at: day(19) },
        { role: "assistant", text: "Done.", at: day(19) + 1 },
        { role: "synthetic", text: "Keep going", at: day(20), metadata: goal },
      ]
      const test = yield* setup([...chats.slice(0, 2), { id: "ses_now", turns }], yield* temp, yes)
      expect((yield* test.offer(two)).status).toBe("error")
      expect(test.asked).toHaveLength(0)
    }),
  )

  it.live("puts no card in a goal's kickoff that lands in a running turn", () =>
    Effect.gen(function* () {
      const turns: Turn[] = [
        { text: "Ship it", at: day(19) },
        { role: "assistant", text: "Starting", at: day(19) + 1, finish: "tool-calls" },
        { role: "synthetic", text: "Keep going", at: day(20), metadata: goal },
      ]
      const test = yield* setup([...chats.slice(0, 2), { id: "ses_now", turns }], yield* temp, yes)
      expect((yield* test.offer(two)).status).toBe("error")
      expect(test.asked).toHaveLength(0)
    }),
  )

  it.live("counts the chat the running one was branched from as an earlier chat", () =>
    Effect.gen(function* () {
      const running = { id: "ses_now", forkOf: "ses_one", turns: [...chats[0].turns, { text: "Ship it", at: day(20) }] }
      const test = yield* setup([...chats.slice(0, 2), running], yield* temp, yes)
      expect((yield* test.offer(two)).status).toBe("completed")
    }),
  )

  const woke: [string, Turn[]][] = [
    [
      "a goal turn that a helper's report carried on",
      [
        { text: "Ship it", at: day(19) },
        { role: "assistant", text: "Done.", at: day(19) + 1 },
        { role: "synthetic", text: "Keep going", at: day(20), metadata: goal },
        { role: "synthetic", text: "Helper done", at: day(21), metadata: { source: "subagent" } },
      ],
    ],
    [
      "a turn woken by a helper's report",
      [
        { text: "Ship it", at: day(19) },
        { role: "assistant", text: "Done.", at: day(19) + 1 },
        { role: "synthetic", text: "Helper done", at: day(20), metadata: { source: "subagent" } },
      ],
    ],
    [
      "a chat with no message of the person's",
      [{ role: "synthetic", text: "Helper done", at: day(20), metadata: { source: "subagent" } }],
    ],
  ]
  for (const [title, turns] of woke)
    it.live(`puts no card in ${title}`, () =>
      Effect.gen(function* () {
        const test = yield* setup([...chats.slice(0, 2), { id: "ses_now", turns }], yield* temp, yes)
        expect((yield* test.offer(two)).status).toBe("error")
        expect(test.asked).toHaveLength(0)
      }),
    )

  const stayed: [string, Turn[]][] = [
    [
      "the engine carried the answer on past the output limit",
      [
        { text: "Ship it", at: day(19) },
        { role: "assistant", text: "Part one", at: day(19) + 1, finish: "length" },
        { role: "synthetic", text: "Continue", at: day(20) },
      ],
    ],
    [
      "a background command ended while the turn was running",
      [
        { text: "Ship it", at: day(19) },
        { role: "assistant", text: "Building", at: day(19) + 1, finish: "tool-calls" },
        { role: "synthetic", text: "Command done", at: day(20), metadata: { source: "shell" } },
      ],
    ],
    [
      "the engine reset the code mode memory as the turn began",
      [
        { text: "Ship it", at: day(19) },
        { role: "synthetic", text: "Reset", at: day(20), metadata: { notice: "repl-reset" } },
      ],
    ],
  ]
  for (const [title, turns] of stayed)
    it.live(`still asks when ${title}`, () =>
      Effect.gen(function* () {
        const test = yield* setup([...chats.slice(0, 2), { id: "ses_now", turns }], yield* temp, yes)
        expect((yield* test.offer(two)).status).toBe("completed")
        expect(test.asked).toHaveLength(1)
      }),
    )

  // A turn ends with an idle marker, not with a step's finish: a tool-calls or length step can be terminal too.
  const wokeAfterIdle: [string, Turn[]][] = [
    [
      "a hosted tool call",
      [
        { text: "Ship it", at: day(19) },
        { role: "assistant", text: "Searching", at: day(19) + 1, finish: "tool-calls", tool: "hosted" },
        { role: "idle", text: "succeeded", at: day(19) + 2 },
        { role: "synthetic", text: "Helper done", at: day(20), metadata: { source: "subagent" } },
      ],
    ],
    [
      "a tool step the person stopped",
      [
        { text: "Ship it", at: day(19) },
        { role: "assistant", text: "Working", at: day(19) + 1, finish: "tool-calls", tool: "local" },
        { role: "idle", text: "interrupted", at: day(19) + 2 },
        { role: "synthetic", text: "Helper done", at: day(20), metadata: { source: "subagent" } },
      ],
    ],
    [
      "output-limit exhaustion",
      [
        { text: "Ship it", at: day(19) },
        { role: "assistant", text: "Part", at: day(19) + 1, finish: "length" },
        { role: "idle", text: "failed", at: day(19) + 2 },
        { role: "synthetic", text: "Helper done", at: day(20), metadata: { source: "subagent" } },
      ],
    ],
  ]
  for (const [title, turns] of wokeAfterIdle)
    it.live(`puts no card in a chat a helper's report woke after a turn that ended with ${title}`, () =>
      Effect.gen(function* () {
        const test = yield* setup([...chats.slice(0, 2), { id: "ses_now", turns }], yield* temp, yes)
        expect((yield* test.offer(two)).status).toBe("error")
        expect(test.asked).toHaveLength(0)
      }),
    )

  // The turn goes on after these steps, so a note that lands while it runs belongs to the person's own turn.
  const stillRunning: [string, Turn[]][] = [
    [
      "a tool step ended with stop but the turn goes on",
      [
        { text: "Ship it", at: day(19) },
        { role: "assistant", text: "Building", at: day(19) + 1, finish: "stop", tool: "local" },
        { role: "synthetic", text: "Command done", at: day(20), metadata: { source: "shell" } },
        { role: "assistant", text: "Done", at: day(21) },
      ],
    ],
    [
      "a failed answer is being retried",
      [
        { text: "Ship it", at: day(19) },
        { role: "assistant", text: "Part", at: day(19) + 1, finish: "error", error: "boom", retry: true },
        { role: "synthetic", text: "Command done", at: day(20), metadata: { source: "shell" } },
        { role: "assistant", text: "Done", at: day(21) },
      ],
    ],
    [
      "the last idle came before the person's turn",
      [
        { text: "Ship it", at: day(19) },
        { role: "assistant", text: "Done", at: day(19) + 1 },
        { role: "idle", text: "succeeded", at: day(19) + 2 },
        { text: "Go on", at: day(20) },
        { role: "synthetic", text: "Command done", at: day(21), metadata: { source: "shell" } },
      ],
    ],
  ]
  for (const [title, turns] of stillRunning)
    it.live(`still asks when ${title}`, () =>
      Effect.gen(function* () {
        const test = yield* setup([...chats.slice(0, 2), { id: "ses_now", turns }], yield* temp, yes)
        expect((yield* test.offer(two)).status).toBe("completed")
        expect(test.asked).toHaveLength(1)
      }),
    )

  it.live("puts no card in a turn a restart carried on", () =>
    Effect.gen(function* () {
      const turns: Turn[] = [
        { text: "Ship it", at: day(19) },
        { role: "synthetic", text: "Restarted", at: day(20), metadata: { notice: "restart" } },
      ]
      const test = yield* setup([...chats.slice(0, 2), { id: "ses_now", turns }], yield* temp, yes)
      expect((yield* test.offer(two)).status).toBe("error")
      expect(test.asked).toHaveLength(0)
    }),
  )

  for (const [title, folder, header, refused] of [
    ["the person renamed", "old-name", "Run the tests before you push", true],
    ["saved under a numbered folder", "run-the-tests-before-you-push-2", "run the tests, before you push!", true],
    ["whose name was given up", "run-the-tests-before-you-push", "Ship with tests", false],
  ] as const)
    it.live(`${refused ? "does not offer" : "offers"} a skill ${title}`, () =>
      Effect.gen(function* () {
        const root = yield* temp
        yield* Effect.promise(() =>
          Bun.write(path.join(root, "config", "skills", folder, "SKILL.md"), `---\nname: "${header}"\n---\n\nOld.\n`),
        )
        const test = yield* setup(chats, root, yes)
        expect((yield* test.offer(two)).status).toBe(refused ? "error" : "completed")
        expect(test.asked).toHaveLength(refused ? 0 : 1)
      }),
    )

  for (const [title, file] of [
    ["a nested folder", "group/deep/SKILL.md"],
    ["a loose file at the root", "loose.md"],
    ["the folder's own SKILL.md", "SKILL.md"],
  ] as const)
    it.live(`does not offer a skill already made in ${title}`, () =>
      Effect.gen(function* () {
        const root = yield* temp
        yield* Effect.promise(() =>
          Bun.write(
            path.join(root, "config", "skills", file),
            '---\nname: "Run the tests before you push"\n---\n\nOld.\n',
          ),
        )
        const test = yield* setup(chats, root, yes)
        expect((yield* test.offer(two)).status).toBe("error")
        expect(test.asked).toHaveLength(0)
      }),
    )

  for (const [title, file, content] of [
    ["a hidden backup folder", ".old/SKILL.md", '---\nname: "Run the tests before you push"\n---\n\nOld.\n'],
    [
      "a folder the loader skips",
      "broken/SKILL.md",
      '---\nname: "Run the tests before you push"\ndescription: 42\n---\n\nOld.\n',
    ],
  ] as const)
    it.live(`offers a skill whose name is only in ${title}`, () =>
      Effect.gen(function* () {
        const root = yield* temp
        yield* Effect.promise(() => Bun.write(path.join(root, "config", "skills", file), content))
        const test = yield* setup(chats, root, yes)
        expect((yield* test.offer(two)).status).toBe("completed")
        expect(test.asked).toHaveLength(1)
      }),
    )

  it.live("offers a skill whose name is only in an empty loose file the loader skips", () =>
    Effect.gen(function* () {
      const root = yield* temp
      yield* Effect.promise(() =>
        Bun.write(path.join(root, "config", "skills", "run-the-tests-before-you-push.md"), ""),
      )
      const test = yield* setup(chats, root, yes)
      expect((yield* test.offer(two)).status).toBe("completed")
      expect(test.asked).toHaveLength(1)
    }),
  )

  it.live("offers a skill whose name is only in a long renamed skill", () =>
    Effect.gen(function* () {
      const root = yield* temp
      const long = "A".repeat(60)
      yield* Effect.promise(() =>
        Bun.write(path.join(root, "config", "skills", "old-name", "SKILL.md"), `---\nname: "${long}X"\n---\n\nOld.\n`),
      )
      const test = yield* setup(chats, root, yes)
      expect((yield* test.offer(two, undefined, long + "Y")).status).toBe("completed")
      expect(test.asked).toHaveLength(1)
    }),
  )

  it.live("still asks after the engine's note of which instruction files it read", () =>
    Effect.gen(function* () {
      const turns: Turn[] = [
        { text: "Ship it", at: day(20) },
        { role: "synthetic", text: "Rules", at: day(21), metadata: { instruction: { paths: ["AGENTS.md"] } } },
      ]
      const test = yield* setup([...chats.slice(0, 2), { id: "ses_now", turns }], yield* temp, yes)
      expect((yield* test.offer(two)).status).toBe("completed")
    }),
  )

  it.live("counts what was said in a branch after it was made", () =>
    Effect.gen(function* () {
      const fork = {
        id: "ses_fork",
        forkOf: "ses_one",
        forkedAt: day(10),
        turns: [{ text: `Please. ${words}.`, at: day(12) }, ...chats[0].turns],
      }
      const test = yield* setup([chats[0], chats[1], fork, chats[2]], yield* temp, yes)
      expect((yield* test.offer([two[0], { note: "openrho:ses_fork", words }])).status).toBe("completed")
    }),
  )

  it.live("does not count a helper's task copied into a branch of the helper's chat", () =>
    Effect.gen(function* () {
      const task = { text: `You must ${words.toLowerCase()}.`, at: day(5) }
      const helper = { id: "ses_helper", parent: "ses_parent", turns: [task] }
      const fork = { id: "ses_helper_fork", forkOf: "ses_helper", turns: [task] }
      const test = yield* setup([helper, fork, chat("ses_two", 9), chats[2]], yield* temp, yes)
      expect((yield* test.offer([{ note: "openrho:ses_helper_fork", words }, two[1]])).status).toBe("error")
      expect(test.asked).toHaveLength(0)
    }),
  )

  it.live("counts the chat two branches back", () =>
    Effect.gen(function* () {
      const said = { text: `No. ${words}, please.`, at: day(5) }
      const original = { id: "ses_original", turns: [said] }
      const middle = { id: "ses_middle", forkOf: "ses_original", turns: [said] }
      const running = { id: "ses_now", forkOf: "ses_middle", turns: [said, { text: "Ship it", at: day(20) }] }
      const test = yield* setup([original, middle, chat("ses_two", 9), running], yield* temp, yes)
      expect((yield* test.offer([{ note: "openrho:ses_original", words }, two[1]])).status).toBe("completed")
    }),
  )

  it.live("does not count a branch's copy of a message since taken back", () =>
    Effect.gen(function* () {
      const copied = { text: `No. ${words}, please.`, at: day(6) }
      const running = { id: "ses_now", turns: [{ text: "Ship it", at: day(20) }] }
      const fork = { id: "ses_fork", forkOf: "ses_now", turns: [copied] }
      const test = yield* setup([chats[0], chats[1], running, fork], yield* temp, yes)
      expect((yield* test.offer([two[0], { note: "openrho:ses_fork", words }])).status).toBe("error")
      expect(test.asked).toHaveLength(0)
    }),
  )

  it.live("does not ask again for a skill that was made", () =>
    Effect.gen(function* () {
      const test = yield* setup(chats, yield* temp, yes)
      expect((yield* test.offer(two)).status).toBe("completed")
      expect((yield* test.offer(two)).status).toBe("error")
      expect(test.asked).toHaveLength(1)
      expect(yield* test.skills).toHaveLength(1)
    }),
  )

  it.live("stays refused when the same skill comes back with other words", () =>
    Effect.gen(function* () {
      const root = yield* temp
      yield* (yield* setup(chats, root, answered(SkillRepeatTool.NEVER))).offer(two)
      const other = "Check the tests pass before anything is pushed"
      const again = yield* setup([...chats, chat("ses_three", 12, other), chat("ses_four", 14, other)], root, yes)
      const result = yield* again.offer([
        { note: "openrho:ses_three", words: other },
        { note: "openrho:ses_four", words: other },
      ])
      expect(result.status).toBe("error")
      expect(again.asked).toHaveLength(0)
    }),
  )

  it.live("keeps no key in what it remembers of a no", () =>
    Effect.gen(function* () {
      const key = "ghp_" + "FakeOnly0123456789ABCDEF".repeat(2)
      const said = `${words} with ${key}`
      const root = yield* temp
      const test = yield* setup(
        [chat("ses_one", 5, said), chat("ses_two", 9, said)],
        root,
        answered(SkillRepeatTool.NEVER),
      )
      yield* test.offer([
        { note: "openrho:ses_one", words: said },
        { note: "openrho:ses_two", words: said },
      ])
      const kept = yield* Effect.promise(() => fs.readFile(path.join(root, "kept.json"), "utf8"))
      expect(kept).toContain("[REDACTED]")
      expect(kept).not.toContain(key)
    }),
  )

  it.live("asks for no permission in a turn that a clock started", () =>
    Effect.gen(function* () {
      const running = { id: "ses_now", turns: [{ text: "Ship it", at: day(20), clock: true }] }
      const test = yield* setup([...chats.slice(0, 2), running], yield* temp, yes)
      expect((yield* test.offer(two)).status).toBe("error")
      expect(test.asserts).toHaveLength(0)
    }),
  )

  it.live("covers a key in the text, on the card and in the file", () =>
    Effect.gen(function* () {
      const key = "ghp_" + "FakeOnly0123456789ABCDEF".repeat(2)
      const test = yield* setup(chats, yield* temp, yes)
      yield* test.offer(two, `${words}. Use ${key}.`)
      expect(yield* test.skill).not.toContain(key)
      expect(yield* test.skill).toContain("[REDACTED]")
      expect(JSON.stringify(test.asked)).not.toContain(key)
    }),
  )

  it.live("does not ask with the memory off, nor where nobody may be asked", () =>
    Effect.gen(function* () {
      const off = yield* setup(chats, yield* temp, yes)
      off.store.setEnabled(false)
      expect((yield* off.offer(two)).status).toBe("error")
      expect(off.asked).toHaveLength(0)
      const helper = yield* setup(chats, yield* temp, yes, true)
      expect((yield* helper.offer(two)).status).toBe("error")
      expect(helper.asked).toHaveLength(0)
    }),
  )

  it.live("an agent that may not ask questions does not see the tool", () =>
    Effect.gen(function* () {
      const test = yield* setup(chats, yield* temp, yes)
      const names = (rules?: Permission.Ruleset) =>
        Effect.gen(function* () {
          return (yield* toolDefinitions(yield* Tool.Service, rules)).map((tool) => tool.name)
        }).pipe(Effect.provide(test.layer), Effect.scoped)
      expect(yield* names()).toContain(SkillRepeatTool.name)
      expect(yield* names([{ action: "question", resource: "*", effect: "deny" }])).not.toContain(SkillRepeatTool.name)
    }),
  )
})
