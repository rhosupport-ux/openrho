import { describe, expect } from "bun:test"
import { Effect, Layer } from "effect"
import { AppNodeBuilder } from "@openrho/core/effect/app-node-builder"
import { Form } from "@openrho/core/form"
import { Permission } from "@openrho/core/permission"
import { Session } from "@openrho/core/session"
import { Tool } from "@openrho/core/tool"
import { ConnectAppTool } from "@openrho/core/tool/plugin/connect-app"
import { makeLocationNode } from "@openrho/util/effect/app-node"
import { LayerNode } from "@openrho/util/effect/layer-node"
import { testEffect } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { executeTool, registerToolPlugin, toolIdentity, toolNodeReplacements } from "./lib/tool"

const state: { asked?: Form.CreateInput; answer: Form.TerminalState; deny: boolean } = {
  answer: { status: "cancelled" },
  deny: false,
}

const it = testEffect(
  AppNodeBuilder.build(
    LayerNode.group([
      Tool.node,
      makeLocationNode({
        name: "test/connect-app-plugin",
        layer: Layer.effectDiscard(registerToolPlugin(ConnectAppTool.Plugin)),
        deps: [Tool.node, Permission.node, Form.node],
      }),
    ]),
    [
      ...toolNodeReplacements(
        permissionLayer({
          assert: (input) =>
            state.deny
              ? Effect.fail(
                  new Permission.BlockedError({ rules: [], permission: input.action, resources: input.resources }),
                )
              : Effect.void,
        }),
      ),
      Form.node.replace(
        Layer.mock(Form.Service, {
          ask: (input: Form.CreateInput) =>
            Effect.sync(() => {
              state.asked = input

              return state.answer
            }),
        }),
      ),
    ],
  ),
)

const call = Effect.gen(function* () {
  state.asked = undefined

  return yield* executeTool(yield* Tool.Service, {
    sessionID: Session.ID.make("ses_connect_app"),
    ...toolIdentity,
    call: {
      type: "tool-call",
      id: "call_app",
      name: ConnectAppTool.name,
      input: { app: "gmail", reason: "Send the summary" },
    },
  })
})

describe("ConnectAppTool", () => {
  it.effect("shows the app's card and goes on when it is connected", () =>
    Effect.gen(function* () {
      state.deny = false
      state.answer = { status: "answered", answer: { status: "connected" } }

      expect(yield* call).toMatchObject({ output: { app: "gmail", status: "connected" } })
      expect(state.asked?.metadata).toMatchObject({ kind: "connect-app", app: "gmail", tool: { id: "call_app" } })
    }),
  )

  it.effect("goes on without it when the person says so, and tells the agent not to ask again", () =>
    Effect.gen(function* () {
      state.answer = { status: "answered", answer: { status: "skipped" } }

      const result = yield* call

      expect(result).toMatchObject({ output: { app: "gmail", status: "skipped" } })
      expect(JSON.stringify(result)).toContain("Do not ask for it again")
    }),
  )

  it.effect("an agent that may not ask the person anything shows no card", () =>
    Effect.gen(function* () {
      state.deny = true

      expect(yield* call).toMatchObject({ status: "error" })
      expect(state.asked).toBeUndefined()
      state.deny = false
    }),
  )
})
