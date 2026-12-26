import { TestAI } from "@openrho/ai/testing"
import { beforeEach, expect } from "bun:test"
import {
  ai,
  AI,
  AIError,
  InvalidRequestError,
  StreamEvent,
  LanguageModel,
  Message,
  SystemPart,
  TransportError,
  type LLMRequest,
} from "@openrho/ai/effect"
import { ChatCompletions } from "@openrho/ai/apis"
import { openai } from "@openrho/ai/providers/openai"
import { Agent } from "@openrho/core/agent"
import { Database } from "@openrho/core/database/database"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { aiClient } from "@openrho/core/effect/app-node-platform"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { Bus } from "@openrho/core/bus"
import { SessionEvent } from "@openrho/core/session/event"
import { SessionMessage } from "@openrho/core/session/message"
import { SessionProjector } from "@openrho/core/session/projector"
import { SessionRunnerModel } from "@openrho/core/session/runner/model"
import { SessionTable } from "@openrho/core/session/sql"
import { SessionStore } from "@openrho/core/session/store"
import { SessionTitle } from "@openrho/core/session/title"
import { PluginHooks } from "@openrho/core/plugin/hooks"
import { PluginSupervisor } from "@openrho/core/plugin/supervisor"
import { Location } from "@openrho/core/location"
import { Session } from "@openrho/core/session"
import { Project } from "@openrho/core/project"
import { ProjectTable } from "@openrho/core/project/sql"
import { App } from "@openrho/core/app"
import { Model } from "@openrho/core/model"
import { Provider } from "@openrho/core/provider"
import { AbsolutePath } from "@openrho/core/schema"
import { Money } from "@openrho/schema/money"
import { Deferred, Effect, Fiber, Layer, Stream } from "effect"
import { FetchHttpClient } from "effect/http"
import { testEffect } from "./lib/effect"

let requests: LLMRequest[] = []
let selectedSmall: Model.Info | undefined
let selectedPrimary: Model.Info | undefined
let selections: Array<Session.Info["model"]> = []
const model = LanguageModel.make({
  id: "title-model",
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
const providerRejected = (input: { readonly message: string }) =>
  new AIError({ reason: new InvalidRequestError(input) })

const successfulTitle = () =>
  Stream.make(
    StreamEvent.textDelta({ id: "title", text: "Generated Title\n" }),
    StreamEvent.finish({
      reason: "stop",
      usage: {
        inputTokens: 15,
        outputTokens: 6,
        nonCachedInputTokens: 10,
        cacheReadInputTokens: 3,
        cacheWriteInputTokens: 2,
        reasoningTokens: 2,
      },
    }),
  )
let titleStream: (request: LLMRequest) => Stream.Stream<StreamEvent, AIError> = successfulTitle
const client = TestAI.layer({
  stream: (request: LLMRequest) => {
    requests.push(request)
    return titleStream(request)
  },
  generate: () => Effect.die("unused"),
})
const models = Layer.mock(SessionRunnerModel.Service)({
  resolve: (session) => {
    selections.push(session.model)
    return Effect.succeed(
      SessionRunnerModel.resolved(session.model?.id === "title-small" ? smallModel : model, {
        capabilities: { tools: true, input: ["text", "image"], output: ["text"] },
        cost,
        limit: { context: 200_000, output: 32_000 },
        variant: session.model?.variant,
      }),
    )
  },
})
const smallModels = Layer.mock(Model.Service, {
  small: () => Effect.succeed(selectedSmall),
  get: (_providerID, modelID) => Effect.succeed(modelID === selectedPrimary?.id ? selectedPrimary : undefined),
})
const it = testEffect(
  AppNodeBuilder.build(
    LayerNode.group([
      Database.node,
      Bus.node,
      SessionProjector.node,
      SessionStore.node,
      Agent.node,
      PluginHooks.node,
      SessionTitle.node,
    ]),
    [
      aiClient.replace(client),
      Model.node.replace(smallModels),
      SessionRunnerModel.node.replace(models),
      Location.node.replace(Location.boundNode({ directory: AbsolutePath.make("/project") })),
      PluginSupervisor.node.replace(Layer.empty),
    ],
  ),
)

const insertSession = (id: Session.ID, title?: string, created?: number, model?: Model.Ref) =>
  Effect.gen(function* () {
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
        id,
        project_id: Project.ID.global,
        slug: id,
        directory: "/project",
        title,
        model,
        time_created: created,
        version: "test",
      })
      .onConflictDoNothing()
      .run()
      .pipe(Effect.orDie)
  })

const prompt = (sessionID: Session.ID, text: string, metadata?: Record<string, unknown>) =>
  Effect.gen(function* () {
    const bus = yield* Bus.Service
    const messageID = SessionMessage.ID.create()
    yield* bus.publish(SessionEvent.InboxEnqueued, {
      sessionID,
      inboxID: messageID,
      item: { type: "user", payload: { text, metadata }, delivery: "steer" },
    })
    yield* bus.publish(SessionEvent.InboxDelivered, {
      sessionID,
      inboxID: messageID,
    })
  })

const small = Model.Info.make({
  ...Model.Info.default(Provider.ID.make("test"), Model.ID.make("title-small")),
  family: Model.Family.make("gpt-luna"),
  capabilities: { tools: false, input: ["text"], output: ["text"] },
  variants: [
    { id: Model.VariantID.make("low") },
    { id: Model.VariantID.make("none") },
    { id: Model.VariantID.make("high") },
  ],
})
const lowSmall = Model.Info.make({
  ...small,
  variants: [{ id: Model.VariantID.make("low") }, { id: Model.VariantID.make("high") }],
})

beforeEach(() => {
  requests = []
  selectedSmall = undefined
  selectedPrimary = undefined
  selections = []
  titleStream = successfulTitle
})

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

it.effect("generates a title from the sole user message and renames the session", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    const sessionID = Session.ID.make("ses_title_generate")
    yield* insertSession(sessionID)
    yield* prompt(sessionID, "Help me debug the failing build")

    const store = yield* SessionStore.Service
    const title = yield* SessionTitle.Service
    yield* title.generate(sessionID)

    expect(requests).toHaveLength(1)
    expect(requests[0]?.http?.headers).toEqual({
      "x-openrho-session-id": sessionID,
      "x-session-affinity": sessionID,
      "X-Session-Id": sessionID,
      "User-Agent": App.useragent(App.make()),
      "x-openrho-project": Project.ID.global,
      "x-openrho-session": sessionID,
      "x-openrho-client": "openrho",
    })
    expect(requests[0]?.affinity).toBe(sessionID)
    expect(requests[0]?.tools).toEqual([])
    expect(requests[0]?.system.map((part) => part.text)).toEqual(["You are a title generator."])
    expect(JSON.stringify(requests[0]?.messages)).toContain("Help me debug the failing build")
    expect(JSON.stringify(requests[0]?.messages)).not.toContain("Current title:")
    const renamed = yield* store.get(sessionID)
    expect(renamed?.title).toBe("Generated Title")
    expect(renamed?.tokens).toEqual({ input: 10, output: 4, reasoning: 2, cache: { read: 3, write: 2 } })
    expect(renamed?.cost).toBeCloseTo(0.0000233)
  }),
)

for (const timing of ["start", "end"] as const)
  it.effect(`excludes commentary from titles when the response phase arrives at ${timing}`, () =>
    Effect.gen(function* () {
      yield* enableTitleAgent
      const sessionID = Session.ID.make(`ses_title_phase_${timing}`)
      yield* insertSession(sessionID)
      yield* prompt(sessionID, "Investigate performance across four hosts without making changes")
      // Sanitized shape of a live Luna response: both messages are output_text, not reasoning.
      const events = [
        {
          type: "response.output_item.added",
          item: { type: "message", id: "commentary", ...(timing === "start" ? { phase: "commentary" } : {}) },
        },
        {
          type: "response.output_text.delta",
          item_id: "commentary",
          delta: "We need title only. Need capture investigation four machines performance read-only. Title concise.",
        },
        {
          type: "response.output_item.done",
          item: { type: "message", id: "commentary", phase: "commentary" },
        },
        { type: "response.output_item.added", item: { type: "message", id: "final", phase: "final_answer" } },
        { type: "response.output_text.delta", item_id: "final", delta: "Read-only performance investigation" },
        { type: "response.output_item.done", item: { type: "message", id: "final", phase: "final_answer" } },
        { type: "response.completed", response: { id: "response_title" } },
      ]
      titleStream = (request) =>
        ai.stream({ ...request, model: openai({ apiKey: "test" }).model("title-model") }).pipe(
          Stream.provide(AI.fetchLayer),
          Stream.provideService(
            FetchHttpClient.Fetch,
            Object.assign(
              async () =>
                new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""), {
                  headers: { "content-type": "text/event-stream" },
                }),
              { preconnect: fetch.preconnect },
            ),
          ),
        )

      const title = yield* SessionTitle.Service
      yield* title.generate(sessionID)

      const store = yield* SessionStore.Service
      expect(requests).toHaveLength(1)
      expect((yield* store.get(sessionID))?.title).toBe("Read-only performance investigation")
    }),
  )

it.effect("a chat is named by the person's words, not by the lines added for their files", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    const title = yield* SessionTitle.Service
    const store = yield* SessionStore.Service
    const added = "Attached file: `/home/me/shop/cube.stl`"
    const attachments = [{ name: "cube.stl", mime: "text/plain", path: "/home/me/shop/cube.stl" }]
    titleStream = () => Stream.fail(providerRejected({ message: "no model" }))

    for (const [id, words, name] of [
      ["ses_title_file", "what is this", "what is this"],
      ["ses_title_only_file", "", "cube.stl"],
    ] as const) {
      const sessionID = Session.ID.make(id)
      yield* insertSession(sessionID)
      yield* prompt(sessionID, [words, added].filter(Boolean).join("\n"), {
        displayText: words,
        attachments,
        comments: [],
      })
      yield* title.generate(sessionID)

      expect((yield* store.get(sessionID))?.title).toBe(name)
    }

    expect(JSON.stringify(requests[0]?.messages)).toContain("what is this")
    expect(JSON.stringify(requests.map((request) => request.messages))).not.toContain("Attached file")
  }),
)

it.effect("a greeting is the chat's name until the first real task gives it one", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    const sessionID = Session.ID.make("ses_title_greeting")
    yield* insertSession(sessionID)
    yield* prompt(sessionID, "Hi there!")
    const title = yield* SessionTitle.Service
    const store = yield* SessionStore.Service
    const session = store.get(sessionID).pipe(Effect.map((session) => session!))
    expect(yield* title.due(yield* session)).toBe(true)
    yield* title.generate(sessionID)

    expect(requests).toHaveLength(0)
    expect((yield* session).title).toBe("Hi there!")
    expect(yield* title.due(yield* session)).toBe(false)

    yield* prompt(sessionID, "Sort the invoices in Downloads by month")
    expect(yield* title.due(yield* session)).toBe(true)
    yield* title.generate(sessionID)

    expect(JSON.stringify(requests[0]?.messages)).toContain("Sort the invoices")
    expect(JSON.stringify(requests[0]?.messages)).not.toContain("Hi there")
    expect((yield* session).title).toBe("Generated Title")
    expect(yield* title.due(yield* session)).toBe(false)
  }),
)

it.effect("the side chat of a talk keeps the name the talk gave it", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    const sessionID = Session.ID.make("ses_title_side")
    yield* insertSession(sessionID, "How is it going?")
    yield* prompt(sessionID, "Hello there")
    yield* prompt(sessionID, "Make the order button blue")
    const title = yield* SessionTitle.Service
    const session = (yield* (yield* SessionStore.Service).get(sessionID))!
    expect(yield* title.due(session)).toBe(true)
    const metadata = { "openrho/beside": { sessionID: "ses_main", title: "The order button" } }
    expect(yield* title.due({ ...session, metadata })).toBe(false)
  }),
)

it.effect("a chat an older version called Greeting gets a name too, one the person named does not", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    const title = yield* SessionTitle.Service
    const store = yield* SessionStore.Service
    for (const [id, name, due] of [
      ["ses_title_old", "Greeting", true],
      ["ses_title_old_long", "Quick greeting and check-in", true],
      ["ses_title_first_ask", "Write the offer for the cafe", true],
      ["ses_title_own", "Harbour Cafe", false],
      ["ses_title_own_hello", "Hello Kitty shop", false],
    ] as const) {
      const sessionID = Session.ID.make(id)
      yield* insertSession(sessionID, name)
      yield* prompt(sessionID, "hey")
      yield* prompt(sessionID, "Write the offer for the cafe")
      expect(yield* title.due((yield* store.get(sessionID))!)).toBe(due)
    }
  }),
)

it.effect("runs title hooks instead of context hooks", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    const sessionID = Session.ID.make("ses_title_hook")
    yield* insertSession(sessionID)
    yield* prompt(sessionID, "Redact this message")

    const hooks = yield* PluginHooks.Service
    let contexts = 0
    yield* hooks.register("session", "context", () => Effect.sync(() => contexts++))
    yield* hooks.register("session", "title", (event) =>
      Effect.sync(() => {
        expect(event.sessionID).toBe(sessionID)
        expect(event.system.map((part) => part.text)).toEqual(["You are a title generator."])
        event.system.push(SystemPart.make("Prefer short titles."))
        event.messages = [Message.user("[redacted]")]
        event.options.maxTokens = 32
        event.options.reasoningEffort = "low"
      }),
    )

    const title = yield* SessionTitle.Service
    yield* title.generate(sessionID)

    expect(contexts).toBe(0)
    expect(requests).toHaveLength(1)
    expect(requests[0]?.system.map((part) => part.text)).toEqual(["You are a title generator.", "Prefer short titles."])
    expect(JSON.stringify(requests[0]?.messages)).not.toContain("Redact this message")
    expect(requests[0]?.maxTokens).toBe(32)
    expect(requests[0]?.native).toEqual({ reasoningEffort: "low" })
  }),
)

it.effect("uses a hook-provided title without a model request", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    const sessionID = Session.ID.make("ses_title_result")
    yield* insertSession(sessionID)
    yield* prompt(sessionID, "Name this one")

    const hooks = yield* PluginHooks.Service
    yield* hooks.register("session", "title", (event) =>
      Effect.sync(() => {
        event.result = "Plugin Title"
      }),
    )

    const title = yield* SessionTitle.Service
    yield* title.generate(sessionID)

    expect(requests).toHaveLength(0)
    const store = yield* SessionStore.Service
    expect((yield* store.get(sessionID))?.title).toBe("Plugin Title")
  }),
)

it.effect("uses a small model from the primary provider", () =>
  Effect.gen(function* () {
    selectedSmall = small
    yield* enableTitleAgent
    const sessionID = Session.ID.make("ses_title_small_model")
    yield* insertSession(sessionID)
    yield* prompt(sessionID, "Use a small model for this title")

    const title = yield* SessionTitle.Service
    yield* title.generate(sessionID)

    expect(requests.map((request) => String(request.model.id))).toEqual(["title-small"])
    expect(selections[1]?.variant).toBe(Model.VariantID.make("none"))
    const store = yield* SessionStore.Service
    expect((yield* store.get(sessionID))?.title).toBe("Generated Title")
  }),
)

it.effect("falls back to the primary model when the small model fails", () =>
  Effect.gen(function* () {
    titleStream = () =>
      requests.length === 1 ? Stream.fail(providerRejected({ message: "Small model unavailable" })) : successfulTitle()
    selectedSmall = lowSmall
    yield* enableTitleAgent
    const sessionID = Session.ID.make("ses_title_small_fallback")
    yield* insertSession(
      sessionID,
      undefined,
      undefined,
      Model.Ref.make({
        providerID: Provider.ID.make("test"),
        id: Model.ID.make("title-model"),
        variant: Model.VariantID.make("high"),
      }),
    )
    yield* prompt(sessionID, "Fall back when title generation fails")

    const attempted: Model.Ref[] = []
    const hooks = yield* PluginHooks.Service
    yield* hooks.register("session", "model.request", (event) =>
      Effect.sync(() => {
        attempted.push(event.model)
      }),
    )

    const title = yield* SessionTitle.Service
    yield* title.generate(sessionID)

    expect(requests.map((request) => String(request.model.id))).toEqual(["title-small", "title-model"])
    expect(attempted.map((model) => String(model.variant))).toEqual(["low", "high"])
    const store = yield* SessionStore.Service
    expect((yield* store.get(sessionID))?.title).toBe("Generated Title")
  }),
)

const primaryRef = (variant?: string) =>
  Model.Ref.make({
    providerID: Provider.ID.make("test"),
    id: Model.ID.make("title-model"),
    ...(variant ? { variant: Model.VariantID.make(variant) } : {}),
  })
const primaryInfo = (variants: string[]) =>
  Model.Info.make({
    ...Model.Info.default(Provider.ID.make("test"), Model.ID.make("title-model")),
    variants: variants.map((id) => ({ id: Model.VariantID.make(id) })),
  })

const titleAttempts = (sessionID: Session.ID, text: string, variant?: string) =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    yield* insertSession(sessionID, undefined, undefined, primaryRef(variant))
    yield* prompt(sessionID, text)
    const attempted: Model.Ref[] = []
    const hooks = yield* PluginHooks.Service
    yield* hooks.register("session", "model.request", (event) =>
      Effect.sync(() => {
        attempted.push(event.model)
      }),
    )
    const title = yield* SessionTitle.Service
    yield* title.generate(sessionID)
    const store = yield* SessionStore.Service
    return { attempted: attempted.map((model) => String(model.variant)), title: (yield* store.get(sessionID))?.title }
  })

it.effect("uses the primary model at its lowest variant without a small model", () =>
  Effect.gen(function* () {
    selectedPrimary = primaryInfo(["none", "low", "high"])
    const result = yield* titleAttempts(
      Session.ID.make("ses_title_primary_lowest"),
      "Title with the lowest variant",
      "high",
    )
    expect(result.attempted).toEqual(["none"])
    expect(result.title).toBe("Generated Title")
  }),
)

it.effect("falls back to the selected primary variant when the lowest variant fails", () =>
  Effect.gen(function* () {
    titleStream = () =>
      requests.length === 1 ? Stream.fail(providerRejected({ message: "Variant rejected" })) : successfulTitle()
    selectedPrimary = primaryInfo(["low", "high"])
    const result = yield* titleAttempts(
      Session.ID.make("ses_title_primary_fallback"),
      "Fall back to the selection",
      "high",
    )
    expect(result.attempted).toEqual(["low", "high"])
    expect(result.title).toBe("Generated Title")
  }),
)

it.effect("uses the selected primary variant when no lower variant exists", () =>
  Effect.gen(function* () {
    selectedPrimary = primaryInfo(["high", "max"])
    const result = yield* titleAttempts(Session.ID.make("ses_title_primary_selected"), "No lower variant here", "high")
    expect(result.attempted).toEqual(["high"])
    expect(result.title).toBe("Generated Title")
  }),
)

it.effect("keeps the primary default variant instead of a low variant that may enable reasoning", () =>
  Effect.gen(function* () {
    selectedPrimary = primaryInfo(["low", "high"])
    const result = yield* titleAttempts(
      Session.ID.make("ses_title_primary_default"),
      "Default may not reason",
      undefined,
    )
    expect(result.attempted).toEqual(["default"])
    expect(result.title).toBe("Generated Title")
  }),
)

it.effect("uses the primary none variant from its default variant", () =>
  Effect.gen(function* () {
    selectedPrimary = primaryInfo(["none", "low", "high"])
    const result = yield* titleAttempts(Session.ID.make("ses_title_primary_none"), "Disable reasoning", undefined)
    expect(result.attempted).toEqual(["none"])
    expect(result.title).toBe("Generated Title")
  }),
)

it.effect("generates from the first user message after later messages exist", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    const sessionID = Session.ID.make("ses_title_second_message")
    yield* insertSession(sessionID)
    yield* prompt(sessionID, "First message")
    yield* prompt(sessionID, "Second message")

    const store = yield* SessionStore.Service
    const title = yield* SessionTitle.Service
    yield* title.generate(sessionID)

    expect(requests).toHaveLength(1)
    expect(JSON.stringify(requests[0]?.messages)).toContain("First message")
    expect(JSON.stringify(requests[0]?.messages)).not.toContain("Second message")
    expect((yield* store.get(sessionID))?.title).toBe("Generated Title")
  }),
)

it.effect("retries a legacy persisted fallback title", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    const sessionID = Session.ID.make("ses_title_legacy")
    const created = Date.parse("2026-07-30T18:45:03.662Z")
    yield* insertSession(sessionID, "New session - 2026-07-30T18:45:03.662Z", created)
    yield* prompt(sessionID, "Retry the legacy title")

    const title = yield* SessionTitle.Service
    yield* title.generate(sessionID)

    const store = yield* SessionStore.Service
    expect(requests).toHaveLength(1)
    expect((yield* store.get(sessionID))?.title).toBe("Generated Title")
  }),
)

it.effect("generates a title for an explicitly requested child session", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    const sessionID = Session.ID.make("ses_title_child")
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
        id: sessionID,
        project_id: Project.ID.global,
        parent_id: Session.ID.make("ses_title_parent"),
        slug: sessionID,
        directory: "/project",
        version: "test",
      })
      .onConflictDoNothing()
      .run()
      .pipe(Effect.orDie)
    yield* prompt(sessionID, "Do this subtask")

    const title = yield* SessionTitle.Service
    yield* title.generate(sessionID)
    const store = yield* SessionStore.Service
    expect(requests).toHaveLength(1)
    expect((yield* store.get(sessionID))?.title).toBe("Generated Title")
  }),
)

it.effect("goes by the first words when the title agent is removed", () =>
  Effect.gen(function* () {
    const sessionID = Session.ID.make("ses_title_no_agent")
    yield* insertSession(sessionID)
    yield* prompt(sessionID, "Help me debug the failing build")

    const store = yield* SessionStore.Service
    const title = yield* SessionTitle.Service
    yield* title.generate(sessionID)

    expect(requests).toHaveLength(0)
    const untouched = yield* store.get(sessionID)
    expect(untouched?.title).toBe("Help me debug the failing build")
  }),
)

it.effect("regenerates an existing title using the title agent", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    const sessionID = Session.ID.make("ses_title_regenerate")
    yield* insertSession(sessionID, "Original title")
    yield* prompt(sessionID, "Investigate the login failure")
    const events = yield* Bus.Service
    const assistantMessageID = SessionMessage.ID.create()
    yield* events.publish(SessionEvent.Step.Started, {
      sessionID,
      assistantMessageID,
      agent: Agent.ID.make("build"),
      model: Model.Ref.make({ id: Model.ID.make("title-model"), providerID: Provider.ID.make("test") }),
      started: 0,
    })
    yield* events.publish(SessionEvent.Reasoning.Started, { sessionID, assistantMessageID, ordinal: 0 })
    yield* events.publish(SessionEvent.Reasoning.Ended, {
      sessionID,
      assistantMessageID,
      ordinal: 0,
      text: "Private reasoning that should not appear",
    })
    yield* events.publish(SessionEvent.Text.Started, { sessionID, assistantMessageID, ordinal: 1 })
    yield* events.publish(SessionEvent.Text.Ended, {
      sessionID,
      assistantMessageID,
      ordinal: 1,
      text: "The actual issue is expired OAuth credentials.",
    })
    yield* prompt(sessionID, "Switch to fixing OAuth token refresh")

    const title = yield* SessionTitle.Service
    yield* title.generate(sessionID)

    const store = yield* SessionStore.Service
    expect(requests).toHaveLength(1)
    expect(requests[0]?.system.map((part) => part.text)).toEqual(["You are a title generator."])
    expect(JSON.stringify(requests[0]?.messages)).toContain("Investigate the login failure")
    expect(JSON.stringify(requests[0]?.messages)).toContain("The actual issue is expired OAuth credentials.")
    expect(JSON.stringify(requests[0]?.messages)).toContain("Switch to fixing OAuth token refresh")
    expect(JSON.stringify(requests[0]?.messages)).toContain("Current title: Original title")
    expect(JSON.stringify(requests[0]?.messages)).toContain("Reply with only a different title.")
    expect(JSON.stringify(requests[0]?.messages)).not.toContain("Private reasoning that should not appear")
    expect((yield* store.get(sessionID))?.title).toBe("Generated Title")
  }),
)

it.effect("bounds regeneration context while preserving the original request and recent conversation", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    const sessionID = Session.ID.make("ses_title_regenerate_bounded")
    yield* insertSession(sessionID, "Original title")
    yield* prompt(sessionID, `ORIGINAL_GOAL ${"a".repeat(3_000)} OMITTED_ORIGINAL_END`)
    yield* prompt(sessionID, `OMITTED_OLD_CONTEXT ${"b".repeat(9_000)} RECENT_GOAL`)

    const title = yield* SessionTitle.Service
    yield* title.generate(sessionID)

    const content = requests[0]?.messages[0]?.content[0]
    expect(content?.type).toBe("text")
    if (content?.type !== "text") return
    expect(content.text.length).toBeLessThanOrEqual(8_000)
    expect(content.text).toContain("ORIGINAL_GOAL")
    expect(content.text).toContain("RECENT_GOAL")
    expect(content.text).not.toContain("OMITTED_ORIGINAL_END")
    expect(content.text).not.toContain("OMITTED_OLD_CONTEXT")
  }),
)

it.effect("keeps the clipped regeneration context well formed", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    const sessionID = Session.ID.make("ses_title_regenerate_emoji")
    yield* insertSession(sessionID, "Original title")
    // The leading x puts both cuts, the original request's head and the recent conversation's tail, inside an emoji.
    yield* prompt(sessionID, `x${"😀".repeat(1_500)}`)
    yield* prompt(sessionID, `x${"😀".repeat(5_000)}`)

    const title = yield* SessionTitle.Service
    yield* title.generate(sessionID)

    const content = requests[0]?.messages[0]?.content[0]
    expect(content?.type).toBe("text")
    if (content?.type !== "text") return
    expect(content.text.length).toBeLessThanOrEqual(8_000)
    expect(content.text.length).toBeGreaterThan(7_900)
    expect(content.text.isWellFormed()).toBe(true)
  }),
)

for (const [prefix, stored] of [
  [95, `${"a".repeat(95)}😀...`],
  [96, `${"a".repeat(96)}...`],
] as const)
  it.effect(`clips a long generated title without splitting an emoji after ${prefix} letters`, () =>
    Effect.gen(function* () {
      yield* enableTitleAgent
      titleStream = () =>
        Stream.make(
          StreamEvent.textDelta({ id: "title", text: `${"a".repeat(prefix)}😀${"b".repeat(20)}` }),
          StreamEvent.finish({ reason: "stop" }),
        )
      const sessionID = Session.ID.make(`ses_title_emoji_${prefix}`)
      yield* insertSession(sessionID)
      yield* prompt(sessionID, "Name this session")

      const title = yield* SessionTitle.Service
      yield* title.generate(sessionID)

      const store = yield* SessionStore.Service
      expect((yield* store.get(sessionID))?.title).toBe(stored)
    }),
  )

it.effect("preserves the existing title when regeneration fails", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    const sessionID = Session.ID.make("ses_title_regenerate_failure")
    yield* insertSession(sessionID, "Original title")
    yield* prompt(sessionID, "Fail to regenerate this title")
    titleStream = () => Stream.fail(providerRejected({ message: "Provider unavailable" }))

    const title = yield* SessionTitle.Service
    yield* title.generate(sessionID)

    const store = yield* SessionStore.Service
    expect(requests).toHaveLength(1)
    expect((yield* store.get(sessionID))?.title).toBe("Original title")
  }),
)

it.effect("retries after a failed title request", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    const sessionID = Session.ID.make("ses_title_retry")
    yield* insertSession(sessionID)
    yield* prompt(sessionID, "Retry this title")
    const title = yield* SessionTitle.Service
    titleStream = () => Stream.fail(providerRejected({ message: "Provider unavailable" }))

    yield* title.generate(sessionID)
    titleStream = successfulTitle
    yield* title.generate(sessionID)

    const store = yield* SessionStore.Service
    expect(requests).toHaveLength(2)
    expect((yield* store.get(sessionID))?.title).toBe("Generated Title")
  }),
)

it.effect("goes by the first words after a failed title stream", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    const sessionID = Session.ID.make("ses_title_stream_failure")
    yield* insertSession(sessionID)
    yield* prompt(sessionID, "Please tidy up my Downloads folder, and tell me what can go before you change anything")
    titleStream = () =>
      Stream.fail(
        new AIError({
          reason: new TransportError({ message: "Disconnected", transport: "http", operation: "request" }),
        }),
      )

    const title = yield* SessionTitle.Service
    yield* title.generate(sessionID)

    const store = yield* SessionStore.Service
    expect(requests).toHaveLength(1)
    expect((yield* store.get(sessionID))?.title).toBe("Please tidy up my Downloads folder, and tell me…")
  }),
)

it.effect("preserves a manual rename completed while generation is in flight", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    const sessionID = Session.ID.make("ses_title_manual_rename")
    yield* insertSession(sessionID)
    yield* prompt(sessionID, "Generate this title")
    const started = yield* Deferred.make<void>()
    const release = yield* Deferred.make<void>()
    titleStream = () =>
      Stream.unwrap(
        Deferred.succeed(started, undefined).pipe(
          Effect.andThen(Deferred.await(release)),
          Effect.as(successfulTitle()),
        ),
      )
    const title = yield* SessionTitle.Service
    const fiber = yield* title.generate(sessionID).pipe(Effect.forkScoped)
    yield* Deferred.await(started)
    const events = yield* Bus.Service
    yield* events.publish(SessionEvent.Renamed, { sessionID, title: "Manual title" })
    yield* Deferred.succeed(release, undefined)
    yield* Fiber.join(fiber)

    const store = yield* SessionStore.Service
    expect(requests).toHaveLength(1)
    expect((yield* store.get(sessionID))?.title).toBe("Manual title")
  }),
)

it.effect("preserves a same-text manual rename completed while regeneration is in flight", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    const sessionID = Session.ID.make("ses_title_same_rename")
    yield* insertSession(sessionID, "Same title")
    yield* prompt(sessionID, "Generate this title")
    const started = yield* Deferred.make<void>()
    const release = yield* Deferred.make<void>()
    titleStream = () =>
      Stream.unwrap(
        Deferred.succeed(started, undefined).pipe(
          Effect.andThen(Deferred.await(release)),
          Effect.as(successfulTitle()),
        ),
      )
    const title = yield* SessionTitle.Service
    const fiber = yield* title.generate(sessionID).pipe(Effect.forkScoped)
    yield* Deferred.await(started)
    const events = yield* Bus.Service
    yield* events.publish(SessionEvent.Renamed, { sessionID, title: "Same title" })
    yield* Deferred.succeed(release, undefined)
    yield* Fiber.join(fiber)

    const store = yield* SessionStore.Service
    expect(requests).toHaveLength(1)
    expect((yield* store.get(sessionID))?.title).toBe("Same title")
  }),
)

it.effect("gives a chat its name while the chat's own work goes on", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    const sessionID = Session.ID.make("ses_title_busy")
    yield* insertSession(sessionID)
    yield* prompt(sessionID, "Help me debug the failing build")
    const events = yield* Bus.Service
    const store = yield* SessionStore.Service
    const title = yield* SessionTitle.Service
    // A slow computer: writing takes a while, and parts of the running answer always stand in line before the title.
    yield* events.project(SessionEvent.UsageRecorded, () => Effect.promise(() => Bun.sleep(1)))
    const started = yield* Deferred.make<void>()
    titleStream = () => Stream.unwrap(Deferred.await(started).pipe(Effect.as(successfulTitle())))
    const working = yield* events
      .publish(SessionEvent.UsageRecorded, {
        sessionID,
        source: "generate",
        cost: Money.USD.make(0),
        tokens: { input: 1, output: 1, reasoning: 0, cache: { read: 0, write: 0 } },
      })
      .pipe(
        Effect.andThen(Deferred.succeed(started, undefined)),
        Effect.forever,
        (writer) => Effect.all([writer, writer, writer], { concurrency: "unbounded" }),
        Effect.forkScoped,
      )
    yield* title.generate(sessionID)
    yield* Fiber.interrupt(working)

    expect(requests).toHaveLength(1)
    expect((yield* store.get(sessionID))?.title).toBe("Generated Title")
  }),
)

it.effect("a name the person gives while the made one stands in line wins", () =>
  Effect.gen(function* () {
    yield* enableTitleAgent
    const sessionID = Session.ID.make("ses_title_in_line")
    yield* insertSession(sessionID)
    yield* prompt(sessionID, "Help me debug the failing build")
    const events = yield* Bus.Service
    const store = yield* SessionStore.Service
    const title = yield* SessionTitle.Service
    yield* events.project(SessionEvent.Renamed, () => Effect.promise(() => Bun.sleep(5)))
    const answered = yield* Deferred.make<void>()
    titleStream = () =>
      successfulTitle().pipe(
        Stream.concat(Stream.unwrap(Deferred.succeed(answered, undefined).pipe(Effect.as(Stream.empty)))),
      )
    const person = yield* Deferred.await(answered).pipe(
      Effect.andThen(events.publish(SessionEvent.Renamed, { sessionID, title: "Manual title" })),
      Effect.forkScoped,
    )
    yield* title.generate(sessionID)
    yield* Fiber.join(person)

    expect((yield* store.get(sessionID))?.title).toBe("Manual title")
  }),
)
