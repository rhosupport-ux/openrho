import path from "node:path"
import { describe, expect } from "bun:test"
import { Agent } from "@openrho/core/agent"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { EnvSecret } from "@openrho/core/env-secret"
import { Location } from "@openrho/core/location"
import { Model } from "@openrho/core/model"
import { ModelResolver } from "@openrho/core/model-resolver"
import { Provider } from "@openrho/core/provider"
import { RhoChat } from "@openrho/core/rho/chat"
import { SessionMemory } from "@openrho/core/rho/memory"
import { AbsolutePath } from "@openrho/core/schema"
import { Session } from "@openrho/core/session"
import { SessionMessage } from "@openrho/core/session/message"
import { SessionRunnerModel } from "@openrho/core/session/runner/model"
import { SessionStore } from "@openrho/core/session/store"
import { Tool } from "@openrho/core/tool"
import { VaultMemoryTools } from "@openrho/core/tool/plugin/vault-memory"
import { makeLocationNode } from "@openrho/util/effect/app-node"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { Global } from "@openrho/util/global"
import { DateTime, Effect, Layer } from "effect"
import { location } from "./fixture/location"
import { tmpdir } from "./fixture/tmpdir"
import { it } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { executeTool, registerToolPlugin, toolIdentity, toolNodeReplacements } from "./lib/tool"

const day = (date: number) => DateTime.makeUnsafe(Date.UTC(2026, 11, date))

type Chat = {
  id: string
  agent?: string
  /** Whom a chat of the Chat side is with. */
  with?: string
  parent?: string
  /** What was said, and which agent answered. */
  said: readonly (readonly [text: string, agent: string])[]
}

const setup = (chats: readonly Chat[], root: string) =>
  Effect.sync(() => {
    const directory = AbsolutePath.make(root)
    const info = (chat: Chat, index: number) =>
      ({
        id: chat.id,
        projectID: "shop",
        agent: chat.agent,
        parentID: chat.parent,
        title: chat.id,
        location: { directory },
        time: { created: day(1 + index), updated: day(1 + index) },
        ...(chat.with && { metadata: { [RhoChat.TALKS_TO]: chat.with } }),
      }) as unknown as Session.Info
    const all = chats.map(info)
    const sessions = Layer.mock(SessionStore.Service, {
      get: (id) => Effect.succeed(all.find((session) => session.id === id)),
      list: (input) => Effect.succeed(input?.anchor ? [] : all),
      lastModel: () => Effect.succeed(undefined),
      messagesWithRefs: (input) =>
        Effect.succeed(
          (chats.find((chat) => chat.id === input.sessionID)?.said ?? []).flatMap(([text, agent], index) => [
            { type: "user", id: SessionMessage.ID.make(`msg_u${index}`), text, time: { created: day(1) } } as never,
            {
              type: "assistant",
              id: SessionMessage.ID.make(`msg_a${index}`),
              agent,
              content: [{ type: "text", text: "Noted." }],
              time: { created: day(1) },
            } as never,
          ]),
        ),
    })
    const plugin = makeLocationNode({
      name: "test/vault-memory-plugin",
      layer: Layer.effectDiscard(registerToolPlugin(VaultMemoryTools.Plugin)),
      deps: [Tool.node, SessionMemory.node, Location.node],
    })
    const layer = AppNodeBuilder.build(LayerNode.group([Tool.node, SessionMemory.node, plugin]), [
      ...toolNodeReplacements(permissionLayer({ assert: () => Effect.void })),
      SessionStore.node.replace(sessions),
      EnvSecret.node.replace(
        Layer.mock(EnvSecret.Service, { redactor: () => Effect.succeed({ text: (text: string) => text } as never) }),
      ),
      Location.node.replace(Layer.succeed(Location.Service, Location.Service.of(location({ directory })))),
      Global.node.replace(Global.layerWith({ config: path.join(root, "config"), data: path.join(root, "data") })),
    ])
    const call = (id: string, agent: string, name: string, input: object) =>
      Tool.Service.use((registry) =>
        executeTool(registry, {
          ...toolIdentity,
          sessionID: Session.ID.make(id),
          agent: Agent.ID.make(agent),
          call: { type: "tool-call", id: "call-memory", name, input },
        }),
      ).pipe(Effect.map((result) => JSON.stringify(result)))
    return { layer, call, all }
  })

const temp = Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-own-agent-"))).pipe(
  Effect.map((dir) => dir.path),
)

const chats: Chat[] = [
  { id: "ses_duke_code", agent: "duke", said: [["The boat is cobalt", "duke"]] },
  { id: "ses_duke_chat", agent: "chat", with: "duke", said: [["The sail is cobalt", "chat"]] },
  { id: "ses_vera_chat", agent: "chat", with: "vera", said: [["The garden is cobalt", "chat"]] },
  { id: "ses_rho_chat", agent: "chat", said: [["The house is cobalt", "chat"]] },
  { id: "ses_rho_code", agent: "build", said: [["The shed is cobalt", "build"]] },
  {
    id: "ses_changed",
    agent: "build",
    said: [
      ["The fence is cobalt", "duke"],
      ["Paint it", "build"],
    ],
  },
  { id: "ses_helper", agent: "explore", parent: "ses_vera_chat", said: [["The pond is cobalt", "explore"]] },
  { id: "ses_vera_now", agent: "chat", with: "vera", said: [] },
  { id: "ses_vera_helper_now", agent: "general", parent: "ses_vera_now", said: [] },
]
const things = ["boat", "sail", "garden", "house", "shed", "fence", "pond"]
const known = (text: string) => things.filter((thing) => text.includes(`The ${thing}`))

describe("an agent of the person's own", () => {
  it.live("remembers its own chats of Chat and Code, and no other agent's", () =>
    Effect.gen(function* () {
      const test = yield* setup(chats, yield* temp)
      yield* Effect.gen(function* () {
        const memory = yield* SessionMemory.Service
        yield* memory.backfill
        const search = (id: string, agent: string) =>
          test.call(id, agent, "vault_search", { query: "cobalt", limit: 25 }).pipe(Effect.map(known))

        expect(yield* search("ses_duke_code", "duke")).toEqual(["boat", "sail", "fence"])
        expect(yield* search("ses_duke_chat", "chat")).toEqual(["boat", "sail", "fence"])
        expect(yield* search("ses_vera_now", "chat")).toEqual(["garden", "pond"])
        // A helper it starts looks where it may look itself.
        expect(yield* search("ses_vera_helper_now", "general")).toEqual(["garden", "pond"])
        expect(yield* search("ses_rho_chat", "chat")).toEqual(["house", "shed", "fence"])
        expect(yield* search("ses_rho_code", "build")).toEqual(["house", "shed", "fence"])

        const read = (id: string, note: string) => test.call(id, "chat", "vault_read_session", { note })
        expect(yield* read("ses_vera_now", "ses_vera_chat")).toContain("The garden")
        expect(yield* read("ses_vera_now", "ses_duke_chat")).toContain("No note or session")
        expect(known(yield* test.call("ses_vera_now", "chat", "vault_recent_handoffs", {}))).toEqual(["garden", "pond"])
        expect(known(yield* test.call("ses_vera_now", "chat", "vault_find_sessions", { query: "cobalt" }))).toEqual([])
        expect(yield* test.call("ses_vera_now", "chat", "vault_find_sessions", { query: "cobalt" })).not.toContain(
          "ses_duke",
        )

        const start = yield* memory.context(test.all.find((session) => session.id === "ses_vera_now")!)
        expect(known(start ?? "")).toEqual(["pond"])
      }).pipe(Effect.provide(test.layer), Effect.scoped)
    }),
  )

  it.live("answers in Chat on its own model, and Rho or an agent without one on the usual one", () =>
    Effect.gen(function* () {
      const test = yield* setup(
        [
          { id: "ses_duke", agent: "chat", with: "duke", said: [] },
          { id: "ses_vera", agent: "chat", with: "vera", said: [] },
          { id: "ses_gone", agent: "chat", with: "gone", said: [] },
          { id: "ses_rho", agent: "chat", said: [] },
        ],
        yield* temp,
      )
      const model = (id: string) => Model.Info.default(Provider.ID.make("shop"), Model.ID.make(id))
      const layer = AppNodeBuilder.build(LayerNode.group([SessionRunnerModel.node, Agent.node]), [
        Location.node.replace(
          Layer.succeed(Location.Service, Location.Service.of(location({ directory: AbsolutePath.make("/shop") }))),
        ),
        ModelResolver.node.replace(
          Layer.mock(ModelResolver.Service, { fallback: () => Effect.succeed(model("usual")) }),
        ),
        SessionStore.node.replace(Layer.mock(SessionStore.Service, { lastModel: () => Effect.succeed(undefined) })),
      ])
      yield* Effect.gen(function* () {
        const agents = yield* Agent.Service
        const models = yield* SessionRunnerModel.Service
        yield* agents.transform((editor) => {
          editor.update(RhoChat.agentID, (agent) => {
            agent.mode = "primary"
          })
          editor.update(Agent.ID.make("duke"), (agent) => {
            agent.model = { providerID: Provider.ID.make("shop"), id: Model.ID.make("dukes") }
          })
          editor.update(Agent.ID.make("vera"), () => {})
        })
        const available = () => Effect.succeed([model("usual"), model("dukes"), model("picked")])
        const runs = (session: Session.Info) =>
          models.select(session, available).pipe(Effect.map((found) => String(found.info.id)))
        const [duke, vera, gone, rho] = test.all
        expect(yield* runs(duke)).toBe("dukes")
        expect(yield* runs(vera)).toBe("usual")
        expect(yield* runs(gone)).toBe("usual")
        expect(yield* runs(rho)).toBe("usual")
        const picked = { providerID: Provider.ID.make("shop"), id: Model.ID.make("picked") }
        expect(yield* runs({ ...duke, model: picked })).toBe("picked")
      }).pipe(Effect.provide(layer), Effect.scoped)
    }),
  )
})
