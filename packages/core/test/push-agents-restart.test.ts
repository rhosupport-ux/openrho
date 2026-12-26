import { beforeEach, expect } from "bun:test"
import { createDecipheriv, createECDH, hkdfSync } from "node:crypto"
import { Effect, Layer } from "effect"
import { Bus } from "@openrho/core/bus"
import { KV } from "@openrho/core/kv"
import { PushAgents } from "@openrho/core/push/agents"
import { PushCrypto } from "@openrho/core/push/crypto"
import { PushList } from "@openrho/core/push/list"
import { PushSender } from "@openrho/core/push/sender"
import { HarnessLive } from "@openrho/core/session/harness/live"
import { Push } from "@openrho/schema/push"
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

beforeEach(() => {
  calls = []
})

const unit = testEffect(deps)

unit.effect("a phone that signs up while an agent already waits is told about it", () =>
  Effect.gen(function* () {
    const list = yield* PushList.Service
    const sender = yield* PushSender.Service
    const waiting = agent("claude", "a", "needs-you", "permission", "Fix the login bug")
    const engine = PushAgents.layer({ every: "20 millis", read: async () => [waiting] }).pipe(
      Layer.provide(Layer.succeed(PushList.Service, list)),
      Layer.provide(Layer.succeed(PushSender.Service, sender)),
    )
    // Build the engine with no phone at all, as on a fresh install.
    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* Layer.build(engine)
        yield* drain
        expect(calls).toHaveLength(0)
        // The person signs up the phone while Claude is already waiting.
        yield* phone()
        yield* drain
      }),
    )
    expect(calls).toHaveLength(1)
  }),
)

unit.effect("a notification that went stale while the engine was down is cleared after restart", () =>
  Effect.gen(function* () {
    const list = yield* PushList.Service
    const sender = yield* PushSender.Service
    const key = yield* phone()
    const waiting = agent("claude", "a", "needs-you", "permission", "Fix the login bug")
    const engine = (read: (now: number) => Promise<ReadonlyArray<HarnessLive.Agent>>) =>
      PushAgents.layer({ every: "20 millis", read }).pipe(
        Layer.provide(Layer.succeed(PushList.Service, list)),
        Layer.provide(Layer.succeed(PushSender.Service, sender)),
      )

    let first = 0
    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* Layer.build(engine(async () => (++first === 1 ? [] : [waiting])))
        yield* advance(() => first >= 2)
        yield* advance(() => calls.length >= 1)
      }),
    )
    expect(calls).toHaveLength(1)
    expect(open(key, calls[0]!.box)).toMatchObject({ type: "agent", id: "claude:a" })

    // The engine restarts after the person answered Claude in its own window.
    let second = 0
    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* Layer.build(
          engine(async () => {
            second++
            return []
          }),
        )
        yield* advance(() => second >= 2)
      }),
    )
    expect(calls).toHaveLength(2)
    expect(open(key, calls[1]!.box)).toEqual({ v: 1, type: "clear", ids: ["claude:a"], time: expect.any(Number) })
  }),
)

unit.effect("a reason change while the engine was down is told after restart", () =>
  Effect.gen(function* () {
    const list = yield* PushList.Service
    const sender = yield* PushSender.Service
    const key = yield* phone()
    const permission = agent("claude", "a", "needs-you", "permission", "Fix the login bug")
    const question = agent("claude", "a", "needs-you", "question", "Fix the login bug")
    const engine = (read: (now: number) => Promise<ReadonlyArray<HarnessLive.Agent>>) =>
      PushAgents.layer({ every: "20 millis", read }).pipe(
        Layer.provide(Layer.succeed(PushList.Service, list)),
        Layer.provide(Layer.succeed(PushSender.Service, sender)),
      )

    let first = 0
    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* Layer.build(engine(async () => (++first === 1 ? [] : [permission])))
        yield* advance(() => first >= 2)
        yield* advance(() => calls.length >= 1)
      }),
    )
    expect(open(key, calls[0]!.box)).toMatchObject({ body: "Claude asks for your OK" })

    let second = 0
    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* Layer.build(engine(async () => (++second === 1 ? [question] : [question])))
        yield* advance(() => second >= 3)
      }),
    )
    expect(calls).toHaveLength(2)
    expect(open(key, calls[1]!.box)).toMatchObject({ body: "Claude has a question" })
  }),
)

unit.effect("the loop goes on after a failed hasDevices", () =>
  Effect.gen(function* () {
    const list = yield* PushList.Service
    const sender = yield* PushSender.Service
    // Without a phone nothing is read at all, so one is signed up.
    yield* phone()
    let reads = 0
    let asked = 0
    const fake = PushList.Service.of({
      ...list,
      hasDevices: () => (++asked === 1 ? Effect.die("the database is down") : list.hasDevices()),
    })
    const engine = PushAgents.layer({
      every: "20 millis",
      read: async () => {
        reads++
        return []
      },
    }).pipe(
      Layer.provide(Layer.succeed(PushList.Service, fake)),
      Layer.provide(Layer.succeed(PushSender.Service, sender)),
    )
    yield* Effect.scoped(
      Effect.gen(function* () {
        yield* Layer.build(engine)
        yield* drain
        yield* drain
      }),
    )
    expect(asked).toBeGreaterThan(1)
    expect(reads).toBeGreaterThan(0)
  }),
)
