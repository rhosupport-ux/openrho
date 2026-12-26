import { describe, expect } from "bun:test"
import fs from "fs/promises"
import path from "path"
import { Effect } from "effect"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { Bus } from "@openrho/core/bus"
import { Database } from "@openrho/core/database/database"
import { Session } from "@openrho/core/session"
import { SessionExecution } from "@openrho/core/session/execution"
import { SessionHarness } from "@openrho/core/session/harness/service"
import { SessionInbox } from "@openrho/core/session/inbox"
import { SessionProjector } from "@openrho/core/session/projector"
import { SessionStore } from "@openrho/core/session/store"
import { SessionTransfer } from "@openrho/core/session/transfer"
import { InstructionEntry } from "@openrho/core/session/instruction-entry"
import { SessionMemory } from "@openrho/core/rho/memory"
import { Project } from "@openrho/core/project"
import { LocationServiceMap } from "@openrho/core/location-service-map"
import { testEffect } from "./lib/effect"
import { globalProjectNode } from "./lib/project"
import { promptLocationNode } from "./fixture/prompt-location"
import { tmpdirScoped } from "./fixture/tmpdir"

const it = testEffect(
  AppNodeBuilder.build(
    LayerNode.group([
      Database.node,
      Bus.node,
      SessionProjector.node,
      SessionStore.node,
      SessionInbox.node,
      Session.node,
      SessionTransfer.node,
      SessionHarness.node,
      SessionMemory.node,
      InstructionEntry.node,
    ]),
    [
      Bus.node.replace(Bus.configured({ persist: true })),
      Project.node.replace(globalProjectNode),
      LocationServiceMap.node.replace(promptLocationNode),
      SessionExecution.node.replace(SessionExecution.noopLayer),
    ],
  ),
)

const claudeChat = (id: string, ask: string, answer: string) =>
  [
    {
      isSidechain: false,
      userType: "external",
      cwd: "/work/shop",
      sessionId: id,
      version: "2.0.76",
      type: "user",
      uuid: "u1",
      timestamp: new Date().toISOString(),
      message: { role: "user", content: ask },
    },
    {
      isSidechain: false,
      userType: "external",
      cwd: "/work/shop",
      sessionId: id,
      version: "2.0.76",
      type: "assistant",
      uuid: "a1",
      timestamp: new Date().toISOString(),
      requestId: "req_1",
      message: { role: "assistant", model: "claude-opus-4-5", content: [{ type: "text", text: answer }] },
    },
  ]
    .map((line) => JSON.stringify(line))
    .join("\n")

/** The import answers before memory has read the chat: give it a few seconds. */
const found = (memory: SessionMemory.Service["Service"], query: string) =>
  Effect.gen(function* () {
    for (let i = 0; i < 60; i++) {
      const hits = memory.store!.search({ query }).hits
      if (hits > 0) return hits
      yield* Effect.sleep("50 millis")
    }
    return 0
  })

describe("chats brought over from another tool", () => {
  it.live("are in memory at once, without a restart or a new run", () =>
    Effect.gen(function* () {
      const { path: home } = yield* tmpdirScoped()
      const id = crypto.randomUUID()
      const file = path.join(home, ".claude", "projects", "-work-shop", `${id}.jsonl`)
      const word = `marmalade${Date.now()}`
      yield* Effect.promise(async () => {
        await fs.mkdir(path.dirname(file), { recursive: true })
        await fs.writeFile(file, claudeChat(id, "What is the gate word?", `The gate word is ${word}.`))
      })
      const harness = yield* SessionHarness.Service
      const memory = yield* SessionMemory.Service

      const report = yield* harness.import({ home })

      expect(report.imported).toHaveLength(1)
      expect(yield* found(memory, word)).toBeGreaterThan(0)
    }),
  )

  /** A home that said yes and ticked "new chats from now on", and a way to write a chat there as Claude Code would. */
  const agreed = Effect.gen(function* () {
    const { path: home } = yield* tmpdirScoped()
    const harness = yield* SessionHarness.Service
    const memory = yield* SessionMemory.Service
    yield* harness.settleOffer({ home, outcome: "imported" })
    yield* harness.intake({ home, on: true })
    const write = (id: string, ...turns: [string, string][]) =>
      Effect.promise(async () => {
        await new Promise((done) => setTimeout(done, 20))
        const file = path.join(home, ".claude", "projects", "-work-shop", `${id}.jsonl`)
        await fs.mkdir(path.dirname(file), { recursive: true })
        await fs.writeFile(
          file,
          turns
            .flatMap(([ask, answer], index) =>
              claudeChat(id, ask, answer)
                .replaceAll('"u1"', `"u${index}"`)
                .replaceAll('"a1"', `"a${index}"`)
                .replaceAll('"req_1"', `"req_${index}"`)
                .split("\n"),
            )
            .join("\n"),
        )
      })
    return { home, harness, memory, write }
  })

  it.live("a new chat is taken in by itself after one yes, and read only once", () =>
    Effect.gen(function* () {
      const { home, harness, memory, write } = yield* agreed
      const word = `quince${Date.now()}`
      yield* write(crypto.randomUUID(), ["What is the word?", `It is ${word}.`])

      expect((yield* harness.look({ home })).taken).toHaveLength(1)
      expect(yield* found(memory, word)).toBeGreaterThan(0)
      expect((yield* harness.look({ home })).taken).toHaveLength(0)
    }),
  )

  it.live("a chat that grew has its new turns and the end of its last one", () =>
    Effect.gen(function* () {
      const { home, harness, memory, write } = yield* agreed
      const id = crypto.randomUUID()
      const later = `medlar${Date.now()}`
      const end = `sloe${Date.now()}`
      yield* write(id, ["One?", "Looking."])
      yield* harness.look({ home })
      yield* write(id, ["One?", `Looking. Found ${end}.`], ["Two?", `It is ${later}.`])

      expect((yield* harness.look({ home })).taken).toHaveLength(1)
      expect(yield* found(memory, later)).toBeGreaterThan(0)
      expect(yield* found(memory, end)).toBeGreaterThan(0)
    }),
  )

  it.live("nothing is read without the yes, or switched off", () =>
    Effect.gen(function* () {
      const { home, harness, write } = yield* agreed
      yield* write(crypto.randomUUID(), ["Word?", "Damson."])
      expect(yield* harness.intake({ home, on: false })).toMatchObject({ agreed: true, on: false })
      expect((yield* harness.look({ home })).taken).toHaveLength(0)
      yield* harness.settleOffer({ home, outcome: "dismissed" })
      expect(yield* harness.intake({ home, on: true })).toMatchObject({ agreed: false, on: true })
      expect((yield* harness.look({ home })).taken).toHaveLength(0)
    }),
  )

  it.live("a yes to the first offer alone takes nothing in later: it is off until switched on", () =>
    Effect.gen(function* () {
      const { home, harness, write } = yield* agreed
      const other = (yield* tmpdirScoped()).path
      yield* harness.settleOffer({ home: other, outcome: "imported" })
      expect(yield* harness.intake({ home: other })).toMatchObject({ agreed: true, on: false })
      yield* write(crypto.randomUUID(), ["Word?", "Bullace."])
      yield* harness.intake({ home, on: false })
      expect((yield* harness.look({ home })).taken).toHaveLength(0)
      // From now on: what was written while it was off stays out.
      yield* Effect.sleep("20 millis")
      yield* harness.intake({ home, on: true })
      expect((yield* harness.look({ home })).taken).toHaveLength(0)
    }),
  )

  it.live("with memory off nothing is copied", () =>
    Effect.gen(function* () {
      const { home, harness, memory, write } = yield* agreed
      yield* write(crypto.randomUUID(), ["Word?", "Rowan."])
      memory.store!.setEnabled(false)
      const off = yield* harness.look({ home })
      memory.store!.setEnabled(true)
      expect(off.taken).toHaveLength(0)
      expect((yield* harness.look({ home })).taken).toHaveLength(1)
    }),
  )

  it.live("a name the person gave a chat stays when it grows", () =>
    Effect.gen(function* () {
      const { home, harness, write } = yield* agreed
      const sessions = yield* Session.Service
      const id = crypto.randomUUID()
      yield* write(id, ["One?", "Yes."])
      const [sessionID] = (yield* harness.look({ home })).taken
      yield* sessions.rename({ sessionID: sessionID!, title: "My own name" })
      yield* write(id, ["One?", "Yes."], ["Two?", "Also."])

      expect((yield* harness.look({ home })).taken).toHaveLength(1)
      expect((yield* sessions.get(sessionID!)).title).toBe("My own name")
    }),
  )

  it.live("what was there before the yes and was left out stays out", () =>
    Effect.gen(function* () {
      const { home, harness, write } = yield* agreed
      yield* write(crypto.randomUUID(), ["Old?", "Sorrel."])
      yield* Effect.sleep("20 millis")
      yield* harness.intake({ home, on: false })
      yield* harness.intake({ home, on: true })
      expect((yield* harness.look({ home })).taken).toHaveLength(0)
    }),
  )
})
