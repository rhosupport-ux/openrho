import { expect } from "bun:test"
import { Agent } from "@opencode/core/agent"
import { Bus } from "@opencode/core/bus"
import { Credential } from "@opencode/core/credential"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { Location } from "@opencode/core/location"
import { Model } from "@opencode/core/model"
import { Provider } from "@opencode/core/provider"
import { ProviderStanding } from "@opencode/core/provider-standing"
import { AbsolutePath } from "@opencode/core/schema"
import { Session } from "@opencode/core/session"
import { SessionEvent } from "@opencode/schema/session-event"
import { SessionMessage } from "@opencode/schema/session-message"
import { LayerNode } from "@opencode/util/effect/layer-node"
import { Effect, Layer } from "effect"
import { Integration } from "@opencode/core/integration"
import { location } from "./fixture/location"
import { testEffect } from "./lib/effect"

const it = testEffect(
  AppNodeBuilder.build(
    LayerNode.group([Provider.node, Model.node, ProviderStanding.node, Bus.node, Credential.node]),
    [
      Location.node.replace(
        Layer.succeed(Location.Service, Location.Service.of(location({ directory: AbsolutePath.make("test") }))),
      ),
    ],
  ),
)

const dead = Provider.ID.make("dead")
const works = Provider.ID.make("works")
const model = Model.ID.make("model")

const twoProviders = Effect.gen(function* () {
  const providers = yield* Provider.Service
  yield* providers.transform((editor) => {
    editor.update(dead, () => {})
    editor.models.update(dead, model, (item) => {
      item.time.released = 2000
    })
    editor.update(works, () => {})
    editor.models.update(works, model, (item) => {
      item.time.released = 1000
    })
  })
})

const step = (id: string, end: "refused" | "forbidden" | "answered") =>
  Effect.gen(function* () {
    const bus = yield* Bus.Service
    const sessionID = Session.ID.make(`ses_${id}`)
    const assistantMessageID = SessionMessage.ID.make(`msg_${id}`)
    yield* bus.publish(SessionEvent.Step.Started, {
      sessionID,
      assistantMessageID,
      agent: Agent.ID.make("build"),
      model: { providerID: dead, id: model },
      started: 1,
    })
    if (end === "answered")
      return yield* bus.publish(SessionEvent.Step.Ended, {
        sessionID,
        assistantMessageID,
        finish: "stop",
        cost: 0 as never,
        tokens: { input: 1, output: 1, reasoning: 0, cache: { read: 0, write: 0 } },
      })
    yield* bus.publish(SessionEvent.Step.Failed, {
      sessionID,
      assistantMessageID,
      error:
        end === "refused"
          ? { type: "provider.quota", message: "no balance", status: 402 }
          : { type: "provider.auth", message: "not for this model", status: 403 },
    })
  })

const refused = Effect.gen(function* () {
  const standing = yield* ProviderStanding.Service
  yield* Effect.yieldNow
  yield* Effect.yieldNow
  return yield* standing.list()
})

it.effect("a provider that refuses the key or has no credit is not the silent default", () =>
  Effect.gen(function* () {
    yield* twoProviders
    const models = yield* Model.Service
    const standing = yield* ProviderStanding.Service
    expect((yield* models.default())?.providerID).toBe(dead)
    yield* standing.failed(dead, { type: "provider.auth", message: "bad key", status: 401 })
    expect((yield* models.default())?.providerID).toBe(works)
    // With nothing else to offer, the refused provider is still better than no model.
    yield* standing.failed(works, { type: "provider.quota", message: "no balance", status: 402 })
    expect((yield* models.default())?.providerID).toBe(dead)
    yield* standing.answered(dead)
    expect(yield* standing.list()).toEqual([{ providerID: works, reason: "credit" }])
  }),
)

it.effect("a model somebody configured stays the default whatever its provider last said", () =>
  Effect.gen(function* () {
    yield* twoProviders
    const models = yield* Model.Service
    const standing = yield* ProviderStanding.Service
    yield* models.transform((editor) => editor.default.set(dead, model))
    yield* standing.failed(dead, { type: "provider.auth", message: "bad key", status: 401 })
    expect((yield* models.default())?.providerID).toBe(dead)
  }),
)

it.effect("chats record a refusal and an answer clears it; a 403 about one model does not count", () =>
  Effect.gen(function* () {
    yield* step("a", "forbidden")
    expect(yield* refused).toEqual([])
    yield* step("b", "refused")
    expect(yield* refused).toEqual([{ providerID: dead, reason: "credit" }])
    yield* step("c", "answered")
    expect(yield* refused).toEqual([])
  }),
)

it.effect("a new key clears the refusal", () =>
  Effect.gen(function* () {
    const standing = yield* ProviderStanding.Service
    const credentials = yield* Credential.Service
    yield* standing.failed(dead, { type: "provider.auth", message: "bad key", status: 401 })
    yield* credentials.create({
      integrationID: Integration.ID.make("dead"),
      value: { type: "key", key: "synthetic" },
    })
    expect(yield* refused).toEqual([])
  }),
)
