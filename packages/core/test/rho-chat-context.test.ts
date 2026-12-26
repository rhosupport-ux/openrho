import { describe, expect } from "bun:test"
import { Agent } from "@openrho/core/agent"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { FileMutation } from "@openrho/core/file-mutation"
import { FileWrite } from "@openrho/core/file-write"
import { Flag } from "@openrho/core/flag"
import { Formatter } from "@openrho/core/formatter"
import { InstructionBuiltIns } from "@openrho/core/instructions/builtins"
import { InstructionDiscovery } from "@openrho/core/instruction-discovery"
import { Instructions } from "@openrho/core/instructions/index"
import { Location } from "@openrho/core/location"
import { Mcp } from "@openrho/core/mcp/index"
import { Model } from "@openrho/core/model"
import { Provider } from "@openrho/core/provider"
import { RhoChat } from "@openrho/core/rho/chat"
import { ReferenceInstructions } from "@openrho/core/reference/instructions"
import { AbsolutePath } from "@openrho/core/schema"
import { Session } from "@openrho/core/session"
import { SessionContext } from "@openrho/core/session/context"
import { SkillInstructions } from "@openrho/core/skill/instructions"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { Effect, Layer } from "effect"
import { testEffect } from "./lib/effect"
import { PluginTestLayer } from "./plugin/fixture"

const emptyInstructions = () => Effect.succeed(Instructions.empty)

const layer = Layer.mergeAll(
  PluginTestLayer,
  AppNodeBuilder.build(LayerNode.group([SessionContext.node, FileMutation.node, FileWrite.node, Formatter.node]), [
    Location.node.replace(Location.boundNode({ directory: AbsolutePath.make("/project") })),
    Flag.node.replace(Flag.testLayer([], { app: { channel: "local" } })),
    Mcp.node.replace(
      Layer.mock(Mcp.Service, {
        awaitStartup: () => Effect.void,
        instructions: () => Effect.succeed([]),
        tools: () => Effect.succeed([]),
        servers: () => Effect.succeed([]),
      }),
    ),
    InstructionBuiltIns.node.replace(Layer.mock(InstructionBuiltIns.Service, { load: emptyInstructions })),
    InstructionDiscovery.node.replace(
      Layer.mock(InstructionDiscovery.Service, {
        project: true,
        global: true,
        claude: true,
        load: () => Effect.die(new Error("A chat must not read a project's instructions")),
      }),
    ),
    SkillInstructions.node.replace(Layer.mock(SkillInstructions.Service, { load: emptyInstructions })),
    ReferenceInstructions.node.replace(Layer.mock(ReferenceInstructions.Service, { load: emptyInstructions })),
  ]),
)

const it = testEffect(layer)

describe("the request a chat makes", () => {
  it.effect("has no project instructions, no script tool and no coding tools", () =>
    Effect.gen(function* () {
      const agents = yield* Agent.Service
      const sessions = yield* Session.Service
      const context = yield* SessionContext.Service
      yield* agents.transform((editor) =>
        editor.update(RhoChat.agentID, (agent) => {
          agent.mode = "primary"
          agent.system = RhoChat.PROMPT
        }),
      )

      const session = yield* sessions.create({
        agent: RhoChat.agentID,
        location: Location.Ref.make({ directory: AbsolutePath.make("/project") }),
        model: Model.Ref.make({ providerID: Provider.ID.make("openai"), id: Model.ID.make("gpt-5") }),
      })

      const selected = yield* context.select(session.id)
      const names = selected.tools.definitions.map((tool) => tool.name)

      expect(selected.agent.info.system).toStartWith("You are Rho")
      expect(names).not.toContain("execute")
      expect(names.filter(RhoChat.hides)).toEqual([])
    }),
  )
})
