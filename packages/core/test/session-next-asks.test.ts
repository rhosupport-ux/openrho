import { ChatCompletions } from "@openrho/ai/apis"
import {
  AIError,
  AssistantMessage,
  InvalidRequestError,
  LanguageModel,
  Usage,
  type LLMRequest,
} from "@openrho/ai/effect"
import { TestAI } from "@openrho/ai/testing"
import { Agent } from "@openrho/core/agent"
import { Bus } from "@openrho/core/bus"
import { Config } from "@openrho/core/config"
import { Database } from "@openrho/core/database/database"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { aiClient } from "@openrho/core/effect/app-node-platform"
import { InstructionBuiltIns } from "@openrho/core/instructions/builtins"
import { Instructions } from "@openrho/core/instructions/index"
import { InstructionDiscovery } from "@openrho/core/instruction-discovery"
import { Instance } from "@openrho/core/instance/service"
import { KV } from "@openrho/core/kv"
import { KVTable } from "@openrho/core/kv/sql"
import { Location } from "@openrho/core/location"
import { McpInstructions } from "@openrho/core/mcp/instructions"
import { Model } from "@openrho/core/model"
import { Plugin } from "@openrho/core/plugin"
import { PluginHooks } from "@openrho/core/plugin/hooks"
import { PluginSupervisor } from "@openrho/core/plugin/supervisor"
import { Project } from "@openrho/core/project"
import { ProjectTable } from "@openrho/core/project/sql"
import { Provider } from "@openrho/core/provider"
import { ReferenceInstructions } from "@openrho/core/reference/instructions"
import { AbsolutePath } from "@openrho/core/schema"
import { SessionContext } from "@openrho/core/session/context"
import { SessionEvent } from "@openrho/core/session/event"
import { SessionGenerate } from "@openrho/core/session/generate"
import { SessionMessage } from "@openrho/core/session/message"
import { NextAsks } from "@openrho/core/session/next-asks"
import { SessionProjector } from "@openrho/core/session/projector"
import { SessionRunnerModel } from "@openrho/core/session/runner/model"
import { SessionSchema } from "@openrho/core/session/schema"
import { SessionMessageTable, SessionTable } from "@openrho/core/session/sql"
import { SessionStore } from "@openrho/core/session/store"
import { SkillInstructions } from "@openrho/core/skill/instructions"
import { Tool } from "@openrho/core/tool"
import { Document, Info } from "@openrho/schema/config"
import { Money } from "@openrho/schema/money"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { desc, eq } from "drizzle-orm"
import { beforeEach, expect } from "bun:test"
import { Deferred, Effect, Fiber, Layer, Schema, Stream } from "effect"
import { TestClock } from "effect/testing"
import { testEffect } from "./lib/effect"

const chatModel = LanguageModel.make({
  id: "chat-model",
  provider: "test",
  api: ChatCompletions.with({ baseURL: "https://api.openai.com/v1", metadataKey: "openai" }),
})
const smallModel = LanguageModel.make({
  id: "title-small",
  provider: "test",
  api: ChatCompletions.with({ baseURL: "https://api.openai.com/v1", metadataKey: "openai" }),
})
const cost = [
  {
    input: Money.USDPerMillionTokens.make(1),
    output: Money.USDPerMillionTokens.make(2),
    cache: {
      read: Money.USDPerMillionTokens.make(0.1),
      write: Money.USDPerMillionTokens.make(0.5),
    },
  },
]
const smallInfo = Model.Info.make({
  ...Model.Info.default(Provider.ID.make("test"), Model.ID.make("title-small")),
  family: Model.Family.make("gpt-luna"),
  capabilities: { tools: false, input: ["text"], output: ["text"] },
})
const models = Layer.mock(SessionRunnerModel.Service)({
  resolve: (session) =>
    Effect.succeed(
      SessionRunnerModel.resolved(session.model?.id === "title-small" ? smallModel : chatModel, {
        capabilities: { tools: true, input: ["text", "image"], output: ["text"] },
        cost,
        limit: { context: 200_000, output: 32_000 },
        variant: session.model?.variant,
      }),
    ),
})
const modelInfo = Layer.mock(Model.Service, {
  small: () => Effect.succeed(smallInfo),
  get: () => Effect.succeed(undefined),
})
const builtins = Layer.mock(InstructionBuiltIns.Service, {
  load: () =>
    Effect.succeed(
      Instructions.make({
        key: Instructions.Key.make("test/context"),
        codec: Schema.toCodecJson(Schema.String),
        read: Effect.sync(() => "Initial context"),
        render: {
          initial: String,
          changed: (_previous, current) => current,
        },
      }),
    ),
})
const discovery = Layer.mock(InstructionDiscovery.Service, {
  project: false,
  global: false,
  claude: false,
  load: () => Effect.succeed(Instructions.empty),
})
const skills = Layer.mock(SkillInstructions.Service, { load: () => Effect.succeed(Instructions.empty) })
const references = Layer.mock(ReferenceInstructions.Service, { load: () => Effect.succeed(Instructions.empty) })
const mcp = Layer.mock(McpInstructions.Service, { load: () => Effect.succeed(Instructions.empty) })
const tools = Layer.mock(Tool.Service, {
  snapshot: () => Effect.succeed({ definitions: [], execute: () => Effect.die(new Error("unused")) }),
  transform: () => Effect.die(new Error("unused")),
})

/** What the settings say. Off by nobody: the setting is on unless it says otherwise. */
let setting: boolean | undefined = true
/** What the provider answers, and what it was asked. */
let answer: Effect.Effect<Answer, AIError> = Effect.die(new Error("no answer"))
let requests: LLMRequest[] = []

type Answer = {
  readonly message: AssistantMessage
  readonly usage: Usage
  readonly finish: { readonly reason: "tool-calls" }
}

const success = (asks: { label: string; prompt: string }[]): Answer => ({
  message: new AssistantMessage({
    role: "assistant",
    content: [{ type: "tool-call", id: "call_next", name: SessionGenerate.OUTPUT_TOOL, input: { asks } }],
  }),
  usage: new Usage({ inputTokens: 10, outputTokens: 2, nonCachedInputTokens: 10 }),
  finish: { reason: "tool-calls" },
})

const client = TestAI.layer({
  stream: () => Stream.die(new Error("unused")),
  generate: (request) =>
    Effect.gen(function* () {
      requests.push(request)
      return yield* answer
    }),
})

beforeEach(() => {
  setting = true
  requests = []
  answer = Effect.die(new Error("no answer"))
})

const instances = Layer.effect(
  Instance.Service,
  Effect.gen(function* () {
    const context = yield* SessionContext.Service
    const services = Layer.mergeAll(
      Layer.succeed(SessionContext.Service, context),
      Layer.mock(Config.Service, {
        entries: () => Effect.succeed([new Document({ type: "document", info: Info.make({ next_asks: setting }) })]),
      }),
      Layer.mock(Plugin.Service, { awaitActivation: Effect.void }),
    )
    const service: Instance.Interface = {
      provide: () =>
        Effect.provide(
          Layer.merge(services, Layer.succeed(Instance.Service, service)) as Layer.Layer<Instance.Services>,
        ),
    }
    return service
  }),
)

const nextAsksLayer = NextAsks.layer.pipe(Layer.provide(instances))

const it = testEffect(
  Layer.provideMerge(
    nextAsksLayer,
    AppNodeBuilder.build(
      LayerNode.group([
        Database.node,
        Bus.node,
        Project.node,
        SessionProjector.node,
        SessionStore.node,
        KV.node,
        Agent.node,
        InstructionBuiltIns.node,
        SessionContext.node,
        PluginHooks.node,
        aiClient,
      ]),
      [
        Bus.node.replace(Bus.configured({ persist: true })),
        aiClient.replace(client),
        SessionRunnerModel.node.replace(models),
        Model.node.replace(modelInfo),
        InstructionBuiltIns.node.replace(builtins),
        InstructionDiscovery.node.replace(discovery),
        SkillInstructions.node.replace(skills),
        ReferenceInstructions.node.replace(references),
        McpInstructions.node.replace(mcp),
        PluginSupervisor.node.replace(Layer.empty),
        Tool.node.replace(tools),
        Location.node.replace(Location.boundNode({ directory: AbsolutePath.make("/project") })),
      ],
    ),
  ),
)

const enableTitleAgent = Effect.gen(function* () {
  const agents = yield* Agent.Service
  yield* agents.transform((editor) => {
    editor.update(Agent.ID.make("title"), (agent) => {
      agent.mode = "primary"
      agent.hidden = true
      agent.system = "You are a title generator."
    })
  })
})

const project = Effect.gen(function* () {
  const { db } = yield* Database.Service
  yield* db
    .insert(ProjectTable)
    .values({ id: Project.ID.global, worktree: AbsolutePath.make("/project"), sandboxes: [] })
    .onConflictDoNothing()
    .run()
    .pipe(Effect.orDie)
})

const insertSession = (id: SessionSchema.ID, agent: Agent.ID, time: number, directory = "/project") =>
  Effect.gen(function* () {
    const { db } = yield* Database.Service
    yield* db
      .insert(SessionTable)
      .values({
        id,
        project_id: Project.ID.global,
        slug: id,
        directory,
        title: id,
        version: "test",
        agent,
        time_created: time,
        time_updated: time,
      })
      .run()
      .pipe(Effect.orDie)
  })

const userSays = (sessionID: SessionSchema.ID, text: string) =>
  Effect.gen(function* () {
    const bus = yield* Bus.Service
    const messageID = SessionMessage.ID.create()
    yield* bus.publish(SessionEvent.InboxEnqueued, {
      sessionID,
      inboxID: messageID,
      item: { type: "user", payload: { text }, delivery: "steer" },
    })
    yield* bus.publish(SessionEvent.InboxDelivered, { sessionID, inboxID: messageID })
  })

const agentSays = (sessionID: SessionSchema.ID, agent: Agent.ID, text: string) =>
  Effect.gen(function* () {
    const bus = yield* Bus.Service
    const assistantMessageID = SessionMessage.ID.create()
    yield* bus.publish(SessionEvent.Step.Started, {
      sessionID,
      assistantMessageID,
      agent,
      model: { id: Model.ID.make("chat-model"), providerID: Provider.ID.make("test") },
      started: 0,
    })
    yield* bus.publish(SessionEvent.Text.Started, { sessionID, assistantMessageID, ordinal: 0 })
    yield* bus.publish(SessionEvent.Text.Ended, { sessionID, assistantMessageID, ordinal: 0, text })
    yield* bus.publish(SessionEvent.Step.Ended, {
      sessionID,
      assistantMessageID,
      finish: "stop",
      cost: Money.USD.zero,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    })
  })

const CHAT = SessionSchema.ID.make("ses_next_asks_chat")
const CODE = SessionSchema.ID.make("ses_next_asks_code")

const chat = (text: string) => userSays(CHAT, text)
const answerChat = (text: string) => agentSays(CHAT, Agent.ID.make("chat"), text)

const lastMessage = (sessionID: SessionSchema.ID) =>
  Effect.gen(function* () {
    const { db } = yield* Database.Service
    return yield* db
      .select({ id: SessionMessageTable.id })
      .from(SessionMessageTable)
      .where(eq(SessionMessageTable.session_id, sessionID))
      .orderBy(desc(SessionMessageTable.seq))
      .limit(1)
      .get()
      .pipe(Effect.orDie)
  })

const entry = (sessionID: SessionSchema.ID) =>
  Effect.gen(function* () {
    const kv = yield* KV.Service
    return yield* kv.get("next-asks:" + sessionID)
  })

const PROJECT_A = SessionSchema.ID.make("ses_next_asks_project_a")
const PROJECT_B = SessionSchema.ID.make("ses_next_asks_project_b")

/** The person's words and the agent's, as the title model was given them. */
const promptText = (request: LLMRequest) =>
  request.messages.flatMap((message) =>
    message.role === "user" ? message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])) : [],
  )[0] ?? ""

const three = [
  { label: "Plan the week", prompt: "Help me plan the week." },
  { label: "Sort the photos", prompt: "Sort my photos by month." },
  { label: "Write a note", prompt: "Write a note to the school." },
]

const setup = (text = "Help me plan the week") =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    yield* project
    yield* insertSession(CHAT, Agent.ID.make("chat"), 1_000)
    yield* chat(text)
    yield* answerChat("Here is a plan for the week.")
  })

it.effect("makes one request for a chat that changed, and none for the same chat again", () =>
  Effect.gen(function* () {
    yield* setup()
    const next = yield* NextAsks.Service
    answer = Effect.succeed(success(three))

    yield* next.refresh({ side: "chat" })

    expect(requests).toHaveLength(1)
    expect(String(requests[0]?.model.id)).toBe("title-small")
    const prompt = requests[0]?.messages.flatMap((message) =>
      message.role === "user" ? message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])) : [],
    )
    expect(prompt).toHaveLength(1)
    expect(prompt?.[0]).toContain("<conversation>")
    expect(prompt?.[0]).toContain("Help me plan the week")
    expect(prompt?.[0]).toContain("Here is a plan for the week.")
    expect(requests[0]?.system).toEqual([])

    const kept = yield* entry(CHAT)
    const last = yield* lastMessage(CHAT)
    if (!last) return yield* Effect.die("the chat has no message")
    // What is kept is made for that message, and its words are part of what changed.
    expect(kept).toEqual({ changed: expect.stringContaining(last.id), side: "chat", asks: three })
    expect(yield* next.read({ side: "chat" })).toEqual(three)

    yield* next.refresh({ side: "chat" })
    expect(requests).toHaveLength(1)
  }),
)

it.effect("makes nothing when the setting is off, and throws the kept ones away", () =>
  Effect.gen(function* () {
    yield* setup()
    const next = yield* NextAsks.Service
    answer = Effect.succeed(success(three))
    yield* next.refresh({ side: "chat" })
    expect(requests).toHaveLength(1)
    expect(yield* next.read({ side: "chat" })).toEqual(three)

    setting = false
    expect(yield* next.read({ side: "chat" })).toEqual([])
    expect(yield* entry(CHAT)).toBeUndefined()

    yield* next.refresh({ side: "chat" })
    expect(requests).toHaveLength(1)
    expect(yield* entry(CHAT)).toBeUndefined()
  }),
)

it.effect("asks once when two windows refresh at the same time", () =>
  Effect.gen(function* () {
    yield* setup()
    const next = yield* NextAsks.Service
    const started = yield* Deferred.make<void>()
    const release = yield* Deferred.make<void>()
    answer = Effect.gen(function* () {
      yield* Deferred.succeed(started, undefined)
      yield* Deferred.await(release)
      return success(three)
    })

    const first = yield* next.refresh({ side: "chat" }).pipe(Effect.forkChild({ startImmediately: true }))
    yield* Deferred.await(started)
    yield* next.refresh({ side: "chat" })
    yield* Deferred.succeed(release, undefined)
    yield* Fiber.join(first)

    expect(requests).toHaveLength(1)
  }),
)

it.effect("keeps the old asks when the model fails, and tries again at the next empty page", () =>
  Effect.gen(function* () {
    yield* setup()
    const next = yield* NextAsks.Service
    answer = Effect.succeed(success(three))
    yield* next.refresh({ side: "chat" })
    expect(yield* next.read({ side: "chat" })).toEqual(three)

    yield* chat("And the weekend?")
    answer = Effect.fail(new AIError({ reason: new InvalidRequestError({ message: "refused" }) }))
    yield* next.refresh({ side: "chat" })
    expect(requests).toHaveLength(2)
    expect(yield* next.read({ side: "chat" })).toEqual(three)

    // The model answers again, without a usable ask: the old ones stay, and that change is not paid for twice.
    answer = Effect.succeed(success([]))
    yield* next.refresh({ side: "chat" })
    yield* next.refresh({ side: "chat" })
    expect(requests).toHaveLength(3)
    const kept = yield* entry(CHAT)
    const last = yield* lastMessage(CHAT)
    if (!last) return yield* Effect.die("the chat has no message")
    // What is kept is made for that message, and its words are part of what changed.
    expect(kept).toEqual({ changed: expect.stringContaining(last.id), side: "chat", asks: three })
  }),
)

it.effect("takes a deleted chat's entry along", () =>
  Effect.gen(function* () {
    yield* setup()
    const next = yield* NextAsks.Service
    answer = Effect.succeed(success(three))
    yield* next.refresh({ side: "chat" })
    expect(yield* entry(CHAT)).toBeDefined()

    const bus = yield* Bus.Service
    yield* bus.publish(SessionEvent.Deleted, { sessionID: CHAT })
    yield* Effect.yieldNow
    yield* TestClock.adjust("20 millis")

    expect(yield* entry(CHAT)).toBeUndefined()
  }),
)

it.effect("never uses the other side's chat", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    yield* project
    yield* insertSession(CODE, Agent.ID.make("build"), 1_000)
    yield* userSays(CODE, "Fix the build")
    yield* agentSays(CODE, Agent.ID.make("build"), "The build is fixed.")
    const next = yield* NextAsks.Service

    yield* next.refresh({ side: "chat" })
    expect(requests).toHaveLength(0)
    expect(yield* entry(CODE)).toBeUndefined()
    expect(yield* next.read({ side: "chat" })).toEqual([])

    answer = Effect.succeed(success(three))
    yield* next.refresh({ side: "code" })
    expect(requests).toHaveLength(1)
    expect(yield* next.read({ side: "code" })).toEqual(three)
    expect(yield* next.read({ side: "chat" })).toEqual([])
  }),
)

it.effect("drops a prompt with a key or a web address, and keeps at most three", () =>
  Effect.gen(function* () {
    yield* setup()
    const next = yield* NextAsks.Service
    answer = Effect.succeed(
      success([
        { label: "Plan the week", prompt: "Help me plan the week." },
        { label: "Use this key", prompt: "Use sk-proj-abcdefghijklmnopqrstuvwxyz012345 for it." },
        { label: "Open the site", prompt: "Open https://example.com and read it." },
        { label: "", prompt: "A label is missing." },
        { label: "Plan the week", prompt: "Help me plan the week." },
        { label: "Sort the photos", prompt: "Sort my photos by month." },
        { label: "Write a note", prompt: "Write a note to the school." },
        { label: "Call the bank", prompt: "Call the bank about the card." },
      ]),
    )
    yield* next.refresh({ side: "chat" })

    expect(yield* next.read({ side: "chat" })).toEqual(three)
  }),
)

it.effect("does not move the chat in the list", () =>
  Effect.gen(function* () {
    yield* setup()
    yield* insertSession(CODE, Agent.ID.make("build"), 2_000)
    yield* userSays(CODE, "Fix the build")
    yield* agentSays(CODE, Agent.ID.make("build"), "The build is fixed.")
    const next = yield* NextAsks.Service
    const store = yield* SessionStore.Service
    const before = yield* store.list()
    expect(before.map((session) => session.id)).toEqual([CODE, CHAT])

    answer = Effect.succeed(success(three))
    yield* next.refresh({ side: "chat" })

    const after = yield* store.list()
    expect(after.map((session) => session.id)).toEqual([CODE, CHAT])
  }),
)

it.effect("a failed first attempt is retried once the provider answers again", () =>
  Effect.gen(function* () {
    yield* setup()
    const next = yield* NextAsks.Service
    answer = Effect.fail(new AIError({ reason: new InvalidRequestError({ message: "refused" }) }))
    yield* next.refresh({ side: "chat" })
    expect(requests).toHaveLength(1)
    expect(yield* next.read({ side: "chat" })).toEqual([])

    // The provider answers again, and the chat itself has not changed.
    answer = Effect.succeed(success(three))
    yield* next.refresh({ side: "chat" })
    expect(requests).toHaveLength(2)
    expect(yield* next.read({ side: "chat" })).toEqual(three)
  }),
)

it.effect("a chat deleted while its asks are being made keeps no entry", () =>
  Effect.gen(function* () {
    yield* setup()
    const next = yield* NextAsks.Service
    const started = yield* Deferred.make<void>()
    const release = yield* Deferred.make<void>()
    answer = Effect.gen(function* () {
      yield* Deferred.succeed(started, undefined)
      yield* Deferred.await(release)
      return success(three)
    })

    const making = yield* next.refresh({ side: "chat" }).pipe(Effect.forkChild({ startImmediately: true }))
    yield* Deferred.await(started)

    const bus = yield* Bus.Service
    yield* bus.publish(SessionEvent.Deleted, { sessionID: CHAT })
    yield* Effect.yieldNow
    yield* TestClock.adjust("20 millis")
    expect(yield* entry(CHAT)).toBeUndefined()

    yield* Deferred.succeed(release, undefined)
    yield* Fiber.join(making)
    expect(yield* entry(CHAT)).toBeUndefined()
  }),
)

it.effect("one request per changed chat even when the first run is slow", () =>
  Effect.gen(function* () {
    yield* setup()
    const next = yield* NextAsks.Service
    const started = yield* Deferred.make<void>()
    const release = yield* Deferred.make<void>()
    let calls = 0
    answer = Effect.gen(function* () {
      calls += 1
      if (calls === 1) {
        yield* Deferred.succeed(started, undefined)
        yield* Deferred.await(release)
      }
      return success(three)
    })

    const first = yield* next.refresh({ side: "chat" }).pipe(Effect.forkChild({ startImmediately: true }))
    yield* Deferred.await(started)
    expect(requests).toHaveLength(1)

    // Two minutes pass while the first run is still alive.
    const { db } = yield* Database.Service
    yield* db
      .update(KVTable)
      .set({ time_updated: Date.now() - 3 * 60 * 1000 })
      .where(eq(KVTable.key, "next-asks-claim:" + CHAT))
      .run()
      .pipe(Effect.orDie)

    const second = yield* next.refresh({ side: "chat" }).pipe(Effect.forkChild({ startImmediately: true }))
    yield* Effect.yieldNow
    expect(requests).toHaveLength(1)

    yield* Deferred.succeed(release, undefined)
    yield* Fiber.join(first)
    yield* Fiber.join(second)
  }),
)

it.effect("an ask with a bare non-ASCII web address is dropped", () =>
  Effect.gen(function* () {
    yield* setup()
    const next = yield* NextAsks.Service
    answer = Effect.succeed(
      success([
        { label: "Open it", prompt: "Open сайт.com and read it." },
        { label: "Plan the week", prompt: "Help me plan the week." },
      ]),
    )
    yield* next.refresh({ side: "chat" })
    expect(yield* next.read({ side: "chat" })).toEqual([{ label: "Plan the week", prompt: "Help me plan the week." }])
  }),
)

it.effect("the newest chat of a side is the newest in the folder a new chat is in", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    yield* project
    // One Code chat in each folder; the chat of the other folder is the newer one.
    yield* insertSession(PROJECT_A, Agent.ID.make("build"), 1_000, "/project-a")
    yield* userSays(PROJECT_A, "Fix the invoice in project A")
    yield* agentSays(PROJECT_A, Agent.ID.make("build"), "The invoice is fixed.")
    yield* insertSession(PROJECT_B, Agent.ID.make("build"), 2_000, "/project-b")
    yield* userSays(PROJECT_B, "Rename the client in project B")
    yield* agentSays(PROJECT_B, Agent.ID.make("build"), "The client is renamed.")

    const next = yield* NextAsks.Service
    const askA = { label: "A only", prompt: "About project A." }
    const askB = { label: "B only", prompt: "About project B." }

    // A page in project A is answered from project A's chat, not the newer one of project B.
    answer = Effect.succeed(success([askA]))
    yield* next.refresh({ side: "code", directory: "/project-a" })
    expect(promptText(requests[0]!)).toContain("Fix the invoice in project A")
    expect(promptText(requests[0]!)).not.toContain("Rename the client in project B")
    expect(yield* next.read({ side: "code", directory: "/project-a" })).toEqual([askA])
    // Project B's page shows nothing of project A's asks, and gets its own made from its own chat.
    expect(yield* next.read({ side: "code", directory: "/project-b" })).toEqual([])
    answer = Effect.succeed(success([askB]))
    yield* next.refresh({ side: "code", directory: "/project-b" })
    expect(promptText(requests[1]!)).toContain("Rename the client in project B")
    expect(promptText(requests[1]!)).not.toContain("Fix the invoice in project A")
    expect(yield* next.read({ side: "code", directory: "/project-b" })).toEqual([askB])

    // A caller that names no folder still reads the newest chat of the side, as before.
    expect(yield* next.read({ side: "code" })).toEqual([askB])
    yield* next.refresh({ side: "code" })
    expect(requests).toHaveLength(2)
  }),
)

it.effect("a chat that gains its answer after its asks were made is asked about again", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    yield* project
    yield* insertSession(CHAT, Agent.ID.make("chat"), 1_000)
    yield* chat("Help me plan the week")
    const bus = yield* Bus.Service
    const assistantMessageID = SessionMessage.ID.create()
    yield* bus.publish(SessionEvent.Step.Started, {
      sessionID: CHAT,
      assistantMessageID,
      agent: Agent.ID.make("chat"),
      model: { id: Model.ID.make("chat-model"), providerID: Provider.ID.make("test") },
      started: 0,
    })
    yield* bus.publish(SessionEvent.Text.Started, { sessionID: CHAT, assistantMessageID, ordinal: 0 })

    const next = yield* NextAsks.Service
    answer = Effect.succeed(success(three))
    yield* next.refresh({ side: "chat" })
    expect(requests).toHaveLength(1)
    // The answer has not landed yet, so the model reads only the person's words.
    expect(promptText(requests[0]!)).not.toContain("Here is a plan for the week.")

    // The answer lands on the same assistant message, so its id does not change.
    yield* bus.publish(SessionEvent.Text.Ended, {
      sessionID: CHAT,
      assistantMessageID,
      ordinal: 0,
      text: "Here is a plan for the week.",
    })
    yield* bus.publish(SessionEvent.Step.Ended, {
      sessionID: CHAT,
      assistantMessageID,
      finish: "stop",
      cost: Money.USD.zero,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    })

    yield* next.refresh({ side: "chat" })
    expect(requests).toHaveLength(2)
    expect(promptText(requests[1]!)).toContain("Here is a plan for the week.")
    // The completed answer is not paid for again at the next empty page.
    yield* next.refresh({ side: "chat" })
    expect(requests).toHaveLength(2)
  }),
)

it.effect("an interrupted run lets the next empty page try again at once", () =>
  Effect.gen(function* () {
    yield* setup()
    const next = yield* NextAsks.Service
    const started = yield* Deferred.make<void>()
    const never = yield* Deferred.make<void>()
    answer = Effect.gen(function* () {
      yield* Deferred.succeed(started, undefined)
      yield* Deferred.await(never)
      return success(three)
    })
    const first = yield* next.refresh({ side: "chat" }).pipe(Effect.forkChild({ startImmediately: true }))
    yield* Deferred.await(started)
    // The server stopped while the model was still answering.
    yield* Fiber.interrupt(first)

    answer = Effect.succeed(success(three))
    yield* next.refresh({ side: "chat" })
    expect(requests).toHaveLength(2)
    expect(yield* next.read({ side: "chat" })).toEqual(three)
  }),
)
