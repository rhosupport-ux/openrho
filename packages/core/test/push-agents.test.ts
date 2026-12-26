import { afterEach, beforeEach, describe, expect, it } from "bun:test"
import { createDecipheriv, createECDH, hkdfSync } from "node:crypto"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Effect, Layer } from "effect"
import { Bus } from "@openrho/core/bus"
import { KV } from "@openrho/core/kv"
import { PushAgents } from "@openrho/core/push/agents"
import { PushCrypto } from "@openrho/core/push/crypto"
import { PushList } from "@openrho/core/push/list"
import { PushSender } from "@openrho/core/push/sender"
import { HarnessLive } from "@openrho/core/session/harness/live"
import { Push } from "@openrho/schema/push"
import type { Terminals } from "@openrho/schema/terminals"
import { LayerNodePlatform } from "@openrho/util/effect/app-node-platform"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { advance, drain } from "./lib/clock"
import { testEffect } from "./lib/effect"

interface Call {
  readonly path: string
  readonly box: string
  readonly silent?: boolean
}

let calls: Call[] = []

const relay = async (input: Request | string | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  const text = input instanceof Request ? await input.text() : String(init?.body)
  const body = JSON.parse(text)
  calls.push({ path: url.pathname, box: body.box, silent: body.silent })
  return new Response('{"status":"accepted"}', { status: 202 })
}

const deps = LayerNode.compile(LayerNode.group([PushSender.node, PushList.node, KV.node, Bus.node]), {
  replacements: [LayerNodePlatform.httpFetch.replace(LayerNodePlatform.fetchLayer(relay))],
})

const deviceID = "00000000-0000-4000-8000-000000000010"

const phone = Effect.fn(function* () {
  const list = yield* PushList.Service
  const keys = createECDH("prime256v1")
  keys.generateKeys()
  const registered = yield* list.register(Push.DeviceID.make(deviceID), {
    callbackURL: "https://relay.example.com/v2/notify/ok",
    expiresAt: Date.now() + 86_400_000,
    publicKey: keys.getPublicKey("base64"),
    platform: "android",
    name: "Pixel",
  })
  const shared = keys.computeSecret(Buffer.from(registered.publicKey, "base64"))
  return Buffer.from(hkdfSync("sha256", shared, Buffer.from(deviceID, "utf8"), PushCrypto.context, 32))
})

/** As the server's list of paired phones keeps it: whose messages these are. */
const pairedAs = (owner: string) =>
  Effect.gen(function* () {
    const kv = yield* KV.Service
    yield* kv.set(PushList.ownerKey(deviceID), owner)
  })

const open = (key: Buffer, box: string) => {
  const bytes = Buffer.from(box, "base64")
  const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12))
  decipher.setAAD(Buffer.from(`${PushCrypto.context}:${deviceID}`, "utf8"))
  decipher.setAuthTag(bytes.subarray(bytes.length - 16))
  return JSON.parse(
    Buffer.concat([decipher.update(bytes.subarray(12, bytes.length - 16)), decipher.final()]).toString(),
  )
}

const agent = (
  harness: HarnessLive.Tool,
  externalID: string,
  state: HarnessLive.State,
  reason?: HarnessLive.Agent["reason"],
  title?: string,
): HarnessLive.Agent => ({
  harness,
  id: `${harness}:${externalID}`,
  externalID,
  project: "/work/shop",
  title,
  state,
  reason,
  updatedAt: 1_000,
})

// What the layer reads in each test. The real tool folders are read only through the layer below.
let reader: (now: number) => Promise<ReadonlyArray<HarnessLive.Agent>> = async () => []

const unit = testEffect(Layer.provideMerge(PushAgents.layer({ every: "20 millis", read: (now) => reader(now) }), deps))

let tiles: ReadonlyArray<Terminals.Tile> = []
let looked = () => {}

const inTerminals = testEffect(
  Layer.provideMerge(
    PushAgents.layer({
      every: "20 millis",
      read: (now) => reader(now),
      terminals: Effect.sync(() => {
        looked()
        return tiles
      }),
    }),
    deps,
  ),
)

let home = ""
let scans = 0

const files = testEffect(
  Layer.provideMerge(
    PushAgents.layer({
      every: "20 millis",
      read: async (now) => {
        scans++
        return (await HarnessLive.scan({ home, env: {}, now })).agents
      },
    }),
    deps,
  ),
)

const waiting = (sessionId: string, title: string) => [
  { type: "user", sessionId, cwd: "/work/shop", message: { role: "user", content: title } },
  {
    type: "assistant",
    sessionId,
    message: {
      role: "assistant",
      stop_reason: "tool_use",
      content: [{ type: "tool_use", id: "t1", name: "Bash", input: {} }],
    },
  },
]

const answered = (sessionId: string, title: string) => [
  ...waiting(sessionId, title),
  {
    type: "user",
    sessionId,
    message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "ok" }] },
  },
]

const write = (file: string, lines: unknown[]) =>
  Effect.promise(async () => {
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.writeFile(file, lines.map((line) => JSON.stringify(line)).join("\n") + "\n")
  })

beforeEach(async () => {
  calls = []
  reader = async () => []
  tiles = []
  looked = () => {}
  home = await fs.mkdtemp(path.join(os.tmpdir(), "push-agents-"))
  scans = 0
})

afterEach(async () => {
  await fs.rm(home, { recursive: true, force: true })
})

describe("PushAgents.changes", () => {
  it("tells nothing on the first look", () => {
    const now = agent("claude", "a", "needs-you", "permission")
    expect(PushAgents.changes(undefined, [now])).toEqual({ asked: [], settled: [] })
  })

  it("asks for one that needs the person now and did not before", () => {
    const before = new Map([["claude:a", agent("claude", "a", "works")]])
    const now = agent("claude", "a", "needs-you", "permission")
    expect(PushAgents.changes(before, [now])).toEqual({ asked: [now], settled: [] })
  })

  it("says nothing while the same agent waits for the same reason", () => {
    const now = agent("claude", "a", "needs-you", "permission")
    expect(PushAgents.changes(new Map([[now.id, now]]), [now])).toEqual({ asked: [], settled: [] })
  })

  it("asks again when the reason changes", () => {
    const before = agent("claude", "a", "needs-you", "permission")
    const now = agent("claude", "a", "needs-you", "question")
    expect(PushAgents.changes(new Map([[before.id, before]]), [now])).toEqual({ asked: [now], settled: [] })
  })

  it("settles one that no longer needs the person", () => {
    const before = agent("claude", "a", "needs-you", "permission")
    expect(PushAgents.changes(new Map([[before.id, before]]), [agent("claude", "a", "done")])).toEqual({
      asked: [],
      settled: ["claude:a"],
    })
  })

  it("settles one that is gone", () => {
    const before = agent("codex", "b", "needs-you", "question")
    expect(PushAgents.changes(new Map([[before.id, before]]), [])).toEqual({ asked: [], settled: ["codex:b"] })
  })

  it("says nothing for one that was not waiting and is gone", () => {
    const before = agent("kimi", "c", "works")
    expect(PushAgents.changes(new Map([[before.id, before]]), [])).toEqual({ asked: [], settled: [] })
  })
})

const tile = (key: string, more: Partial<Terminals.Tile> = {}): Terminals.Tile => ({
  key,
  name: "claude-a",
  title: "Fixing the secret login page",
  program: "claude",
  folder: "/work/shop",
  state: "quiet",
  stateAt: 2_000,
  lines: ["never in a message"],
  cols: 80,
  rows: 24,
  phones: [],
  ...more,
})

describe("PushAgents.gather", () => {
  const waits = agent("claude", "a", "needs-you", "permission")
  const seen = (agents: HarnessLive.Agent[], tiles: Terminals.Tile[]) =>
    PushAgents.gather(agents, tiles).map((item) => [item.id, item.state])

  it("tells of an agent in the person's own terminal as that terminal, once, with or without a bell", () => {
    expect(seen([waits], [tile("t")])).toEqual([["terminal:t", "needs-you"]])
    expect(seen([waits], [tile("t", { state: "needs_you" })])).toEqual([["terminal:t", "needs-you"]])
  })

  it("tells of a bell without an agent, and only for terminals the person opened or named", () => {
    const vim = { program: "vim", state: "needs_you" } as const
    expect(seen([], [tile("t", vim), tile("u", { ...vim, name: undefined })])).toEqual([["terminal:t", "needs-you"]])
  })

  it("leaves two agents in one folder to themselves, without a second message for the bell", () => {
    const both = [tile("t", { state: "needs_you" }), tile("u")]
    expect(seen([waits, agent("claude", "b", "works")], both)).toEqual([
      ["claude:a", "needs-you"],
      ["claude:b", "works"],
    ])
  })
})

describe("PushAgents", () => {
  inTerminals.effect(
    "one message for a terminal: its name, never its title or its screen, and gone with the answer",
    () =>
      Effect.gen(function* () {
        const key = yield* phone()
        yield* pairedAs("phone-1")
        tiles = [tile("tmux:hq:@2", { state: "needs_you" })]
        yield* advance(() => calls.length >= 1)
        expect(open(key, calls[0]!.box)).toEqual({
          ...{ v: 1, type: "terminal", id: "terminal:tmux:hq:@2", time: 2_000, attention: true },
          ...{ title: "claude-a", body: "Needs you", data: { terminal: "tmux:hq:@2" } },
        })
        reader = async () => [agent("claude", "a", "needs-you", "permission")]
        let looks = 0
        looked = () => looks++
        yield* advance(() => looks >= 3)
        expect(calls).toHaveLength(1)
        reader = async () => []
        tiles = [tile("tmux:hq:@2", { state: "working" })]
        yield* advance(() => calls.length >= 2)
        expect(open(key, calls[1]!.box)).toMatchObject({ type: "clear" })
      }),
  )

  for (const [who, keep] of [
    ["whose Terminals switch is off", [PushList.terminalsOffKey("phone-1"), true]],
    ["let in through the account", [PushList.doorKey(deviceID), true]],
  ] as const)
    inTerminals.effect(`a phone ${who} hears of no terminal, but still of the agent in it`, () =>
      Effect.gen(function* () {
        const key = yield* phone()
        yield* pairedAs("phone-1")
        const kv = yield* KV.Service
        yield* kv.set(keep[0], keep[1])
        let looks = 0
        looked = () => looks++
        tiles = [tile("name:vim", { name: "secret-plan", program: "vim", state: "needs_you" })]
        yield* advance(() => looks >= 3)
        expect(calls).toEqual([])

        tiles = [tile("name:claude-a", { state: "needs_you" })]
        reader = async () => [agent("claude", "a", "needs-you", "permission", "Shop")]
        yield* advance(() => calls.length >= 1)
        expect(open(key, calls[0]!.box)).toMatchObject({
          ...{ type: "agent", id: "claude:a", title: "Shop", body: "Claude asks for your OK" },
        })
        expect(JSON.stringify(open(key, calls[0]!.box))).not.toMatch(/claude-a|name:|terminal/)
        tiles = [tile("name:claude-a", { state: "working" })]
        reader = async () => [agent("claude", "a", "works")]
        yield* advance(() => calls.length >= 2)
        expect(open(key, calls[1]!.box)).toMatchObject({ type: "clear", ids: ["claude:a"] })
      }),
    )

  inTerminals.effect("a phone nobody knows the switch of hears of no terminal", () =>
    Effect.gen(function* () {
      yield* phone()
      let looks = 0
      looked = () => looks++
      tiles = [tile("name:vim", { program: "vim", state: "needs_you" })]
      yield* advance(() => looks >= 3)
      expect(calls).toEqual([])
    }),
  )

  /** Looks a few times more: what should not come has had its chance. */
  const later = Effect.fnUntraced(function* () {
    let looks = 0
    looked = () => looks++
    yield* advance(() => looks >= 4)
  })
  const got = (key: Buffer) =>
    calls.map((call) => {
      const message = open(key, call.box)
      return message.type === "clear" ? `clear ${message.ids}` : `${message.type} ${message.id}: ${message.body}`
    })
  const asks = agent("claude", "a", "needs-you", "permission")
  const leavesOut = (off: Push.OffKind[]) =>
    Effect.gen(function* () {
      const list = yield* PushList.Service
      yield* list.update(Push.DeviceID.make(deviceID), { settings: { default: "all", off } })
    })
  const switchedOff = Effect.gen(function* () {
    const kv = yield* KV.Service
    yield* kv.set(PushList.terminalsOffKey("phone-1"), true)
  })

  inTerminals.effect("nothing is sent while a phone has that terminal open; what still waits then is told after", () =>
    Effect.gen(function* () {
      const key = yield* phone()
      yield* pairedAs("phone-1")
      tiles = [tile("t", { state: "needs_you", phones: ["Pixel"] })]
      yield* later()
      expect(calls).toEqual([])
      tiles = [tile("t", { state: "needs_you" })]
      yield* later()
      expect(got(key)).toEqual(["terminal terminal:t: Needs you"])
      // Told, looked at and left again: that is no new wait.
      tiles = [tile("t", { state: "needs_you", phones: ["Pixel"] })]
      yield* later()
      tiles = [tile("t", { state: "needs_you" })]
      yield* later()
      expect(calls).toHaveLength(1)
    }),
  )

  inTerminals.effect("what was answered while a phone had it open is never told", () =>
    Effect.gen(function* () {
      yield* phone()
      yield* pairedAs("phone-1")
      tiles = [tile("t", { state: "needs_you", phones: ["Pixel"] })]
      yield* later()
      tiles = [tile("t", { state: "working" })]
      yield* later()
      expect(calls).toEqual([])
    }),
  )

  inTerminals.effect("a phone that left out other agents hears of a terminal only when its bell rang", () =>
    Effect.gen(function* () {
      const key = yield* phone()
      yield* pairedAs("phone-1")
      yield* leavesOut(["other-agents"])
      tiles = [tile("t")]
      reader = async () => [asks]
      yield* later()
      expect(got(key)).toEqual([])
      tiles = [tile("t", { state: "needs_you" })]
      yield* later()
      expect(got(key)).toEqual(["terminal terminal:t: Claude asks for your OK"])
    }),
  )

  inTerminals.effect(
    "a phone without terminals hears nothing of a bell, and of the agent's own question after it",
    () =>
      Effect.gen(function* () {
        const key = yield* phone()
        yield* pairedAs("phone-1")
        yield* switchedOff
        tiles = [tile("t", { state: "needs_you" })]
        reader = async () => [agent("claude", "a", "works")]
        yield* later()
        expect(got(key)).toEqual([])
        reader = async () => [asks]
        yield* later()
        expect(got(key)).toEqual(["agent claude:a: Claude asks for your OK"])
      }),
  )

  inTerminals.effect("the terminal loses its name while the agent waits: its message stays", () =>
    Effect.gen(function* () {
      const key = yield* phone()
      yield* pairedAs("phone-1")
      yield* switchedOff
      tiles = [tile("t")]
      reader = async () => [asks]
      yield* later()
      tiles = [tile("t", { name: undefined })]
      yield* later()
      expect(got(key)).toEqual(["agent claude:a: Claude asks for your OK"])
      reader = async () => []
      yield* later()
      expect(got(key).slice(1)).toEqual(["clear claude:a"])
    }),
  )

  inTerminals.effect("a phone with terminals gets the agent's message for the terminal's then, and keeps it", () =>
    Effect.gen(function* () {
      const key = yield* phone()
      yield* pairedAs("phone-1")
      tiles = [tile("t")]
      reader = async () => [asks]
      yield* later()
      tiles = [tile("t", { name: undefined })]
      yield* later()
      expect(got(key).toSorted()).toEqual([
        "agent claude:a: Claude asks for your OK",
        "clear terminal:t",
        "terminal terminal:t: Claude asks for your OK",
      ])
    }),
  )

  inTerminals.effect("the terminal gets its name while the agent waits: nothing is told again or taken away", () =>
    Effect.gen(function* () {
      const key = yield* phone()
      yield* pairedAs("phone-1")
      tiles = [tile("t", { name: undefined })]
      reader = async () => [asks]
      yield* later()
      tiles = [tile("t")]
      yield* later()
      expect(got(key)).toEqual(["agent claude:a: Claude asks for your OK"])
      reader = async () => []
      yield* later()
      expect(got(key).slice(1)).toEqual(["clear claude:a"])
    }),
  )

  unit.effect("does not read the tool folders while no phone is registered", () =>
    Effect.gen(function* () {
      let reads = 0
      reader = async () => {
        reads++
        return []
      }
      yield* drain
      expect(reads).toBe(0)
    }),
  )

  unit.effect("never looks twice at once", () =>
    Effect.gen(function* () {
      yield* phone()
      let active = 0
      let most = 0
      let reads = 0
      reader = async () => {
        active++
        most = Math.max(most, active)
        reads++
        await Bun.sleep(5)
        active--
        return []
      }
      yield* advance(() => reads >= 3)
      expect(most).toBe(1)
    }),
  )

  unit.effect("skips a failed look and changes nothing", () =>
    Effect.gen(function* () {
      const key = yield* phone()
      const now = agent("claude", "a", "needs-you", "permission")
      let reads = 0
      reader = async () => {
        reads++
        if (reads === 2) throw new Error("the folders could not be read")
        return reads === 1 ? [] : [now]
      }
      yield* advance(() => calls.length >= 1)
      expect(reads).toBeGreaterThanOrEqual(3)
      expect(open(key, calls[0]!.box)).toMatchObject({ type: "agent", id: "claude:a" })
    }),
  )

  unit.effect("sends one message for each agent that starts needing the person", () =>
    Effect.gen(function* () {
      const key = yield* phone()
      let reads = 0
      let current: HarnessLive.Agent[] = []
      reader = async () => {
        reads++
        return current
      }
      // The first look only remembers, so the agents have to start waiting after it.
      yield* advance(() => reads >= 1)
      current = [
        agent("claude", "a", "needs-you", "permission", "Fix the login bug"),
        agent("codex", "b", "needs-you", "question", "Sort the receipts"),
        agent("grok", "c", "needs-you", "sign-in", "Spring prices"),
        agent("grok", "d", "needs-you", "permission", "Rename the photos"),
      ]
      yield* advance(() => calls.length >= 4)
      const messages = calls.map((call) => open(key, call.box)).sort((a, b) => a.id.localeCompare(b.id))
      expect(messages).toEqual([
        {
          v: 1,
          type: "agent",
          id: "claude:a",
          time: 1_000,
          attention: true,
          title: "Fix the login bug",
          body: "Claude asks for your OK",
          data: { harness: "claude", reason: "permission", externalID: "a" },
        },
        {
          v: 1,
          type: "agent",
          id: "codex:b",
          time: 1_000,
          attention: true,
          title: "Sort the receipts",
          body: "Codex has a question",
          data: { harness: "codex", reason: "question", externalID: "b" },
        },
        {
          v: 1,
          type: "agent",
          id: "grok:c",
          time: 1_000,
          attention: true,
          title: "Spring prices",
          body: "Grok Build needs you to sign in",
          data: { harness: "grok", reason: "sign-in", externalID: "c" },
        },
        {
          v: 1,
          type: "agent",
          id: "grok:d",
          time: 1_000,
          attention: true,
          title: "Rename the photos",
          body: "Grok Build asks for your OK",
          data: { harness: "grok", reason: "permission", externalID: "d" },
        },
      ])
    }),
  )

  unit.effect("clears the notification when the agent no longer needs the person", () =>
    Effect.gen(function* () {
      const key = yield* phone()
      let reads = 0
      let now: HarnessLive.Agent[] = []
      reader = async () => {
        reads++
        return now
      }
      yield* advance(() => reads >= 1)
      now = [agent("claude", "a", "needs-you", "permission", "Fix the login bug")]
      yield* advance(() => calls.length >= 1)
      now = []
      yield* advance(() => calls.length >= 2)
      expect(open(key, calls[1]!.box)).toMatchObject({ v: 1, type: "clear", ids: ["claude:a"] })
    }),
  )
})

describe("PushAgents on this computer's folders", () => {
  files.effect("sends one message for a waiting Claude session and clears it when answered", () =>
    Effect.gen(function* () {
      const at = Date.now() - 1_000
      const registry = path.join(home, ".claude/sessions/1.json")
      const transcript = path.join(home, ".claude/projects/-work-shop/aaa.jsonl")
      const row = { kind: "interactive", entrypoint: "cli", cwd: "/work/shop", updatedAt: at, pid: process.pid }
      const key = yield* phone()
      // The layer's first look only remembers, so it must finish over the empty home before the session waits.
      yield* advance(() => scans >= 2)
      yield* write(transcript, waiting("aaa", "Fix the checkout button"))
      yield* write(registry, [{ ...row, sessionId: "aaa", status: "waiting" }])
      yield* advance(() => calls.length >= 1)
      expect(open(key, calls[0]!.box)).toEqual({
        v: 1,
        type: "agent",
        id: "claude:aaa",
        time: at,
        attention: true,
        title: "Fix the checkout button",
        body: "Claude asks for your OK",
        data: { harness: "claude", reason: "permission", externalID: "aaa" },
      })

      yield* write(registry, [{ ...row, sessionId: "aaa", status: "idle", updatedAt: Date.now() }])
      yield* write(transcript, answered("aaa", "Fix the checkout button"))
      yield* advance(() => calls.length >= 2)
      expect(open(key, calls[1]!.box)).toMatchObject({ v: 1, type: "clear", ids: ["claude:aaa"] })
    }),
  )
})
