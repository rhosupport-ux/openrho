import { describe, expect } from "bun:test"
import { Config } from "@openrho/core/config"
import { Mcp } from "@openrho/core/mcp/index"
import { Permission } from "@openrho/core/permission"
import { Plugin } from "@openrho/core/plugin"
import { PluginHost } from "@openrho/core/plugin/host"
import { Session } from "@openrho/core/session"
import { Tool } from "@openrho/core/tool"
import { ChatConnectors } from "@openrho/core/rho/chat-connectors"
import { ConnectorTools } from "@openrho/core/tool/plugin/connectors"
import { Document, type Patch } from "@openrho/schema/config"
import { Effect } from "effect"
import { emptyMcp } from "./fixture/mcp"
import { testEffect } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { executeTool, toolIdentity } from "./lib/tool"
import { makePluginTestLayer } from "./plugin/fixture"

const asked: Permission.AssertInput[] = []
let says: "yes" | "no" = "yes"
const it = testEffect(
  makePluginTestLayer(
    permissionLayer({
      assert: (input) =>
        Effect.suspend(() => {
          asked.push(input)
          return says === "yes" ? Effect.void : Effect.die(new Permission.DeclinedError())
        }),
    }),
  ),
)

const db = { type: "remote" as const, url: "https://db.example/mcp" }

/** The person's own settings with two connectors; `off` stands in the settings and does not run. */
const setup = (
  off: readonly string[],
  permissions: readonly { action: string; resource: string; effect: "deny" | "ask" }[] = [],
) =>
  Effect.gen(function* () {
    asked.length = 0
    says = "yes"
    const patches: Patch[] = []
    const running = new Set(["shop-db", "notes"].filter((name) => !off.includes(name)))
    const config = yield* Config.Service
    yield* ConnectorTools.Plugin.effect(yield* PluginHost.make(yield* Plugin.Service, "test")).pipe(
      Effect.provideService(Config.Service, {
        ...config,
        entries: () =>
          Effect.succeed([
            new Document({
              type: "document",
              info: { mcp: { servers: { "shop-db": db, notes: db } }, permissions },
            }),
          ]),
        update: (patch) =>
          Effect.sync(() => {
            patches.push(patch)
            for (const [name, value] of Object.entries(patch.mcp?.servers ?? {})) if (value) running.add(name)
          }),
      }),
      Effect.provideService(ChatConnectors.Service, { on: () => Effect.succeed(new Set()), set: () => Effect.void }),
      Effect.provideService(Mcp.Service, {
        ...emptyMcp,
        servers: () =>
          Effect.sync(() =>
            [...running].map((name) => ({
              name: Mcp.ServerName.make(name),
              status: { status: "connected" as const },
              tools: 3,
            })),
          ),
      }),
    )
    const registry = yield* Tool.Service
    const run = (code: string) =>
      executeTool(registry, {
        sessionID: Session.ID.make("ses_connectors"),
        ...toolIdentity,
        call: { type: "tool-call", id: "call", name: "execute", input: { code } },
      }).pipe(Effect.map((result) => JSON.stringify(result.output).replaceAll("\\", "")))
    return {
      patches,
      list: run("return (await tools.connectors.list({})).here"),
      add: (id: string) => run(`return await tools.connectors.add({ id: "${id}" })`),
    }
  })

describe("a connector that is not there", () => {
  it.live("one that is switched off is named as off, and switched on after a yes", () =>
    Effect.gen(function* () {
      const { list, add, patches } = yield* setup(["shop-db"])
      expect(yield* list).toContain('{"name":"shop-db","state":"switched off by the person')
      expect(yield* add("shop-db")).toContain('"tools":3')
      expect(asked).toMatchObject([{ action: "connectors_on", resources: ["shop-db"] }])
      expect(patches).toEqual([{ mcp: { servers: { "shop-db": true } } }])
    }),
  )

  it.live("after a No the work goes on without it", () =>
    Effect.gen(function* () {
      const { add, patches } = yield* setup(["shop-db"])
      says = "no"
      expect(yield* add("shop-db")).toContain("The person said no to shop-db. Go on without it")
      expect(yield* add("linear")).toContain("The person said no to Linear. Go on without it")
      expect(patches).toEqual([])
    }),
  )

  it.live("one that is never to be used is not even asked for", () =>
    Effect.gen(function* () {
      const { list, add, patches } = yield* setup(
        ["shop-db"],
        [
          { action: "shop-db_*", resource: "*", effect: "deny" },
          { action: "notes_*", resource: "*", effect: "deny" },
          { action: "notes_find", resource: "*", effect: "ask" },
        ],
      )
      const said = yield* list
      expect(said).toContain('{"name":"shop-db","state":"never to be used')
      expect(said).toContain("Only they can change it, in the Marketplace")
      // One tool of it is allowed to ask, so it is in use.
      expect(said).toContain('{"name":"notes","state":"works"}')
      expect(yield* add("shop-db")).toContain("is never used")
      expect(asked).toEqual([])
      expect(patches).toEqual([])
    }),
  )
})
