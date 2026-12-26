import { expect, test } from "bun:test"
import { Bus } from "@openrho/core/bus"
import { Config } from "@openrho/core/config"
import { Guard } from "@openrho/core/guard"
import { Mcp } from "@openrho/core/mcp/index"
import { McpMay } from "@openrho/core/mcp/may"
import { PermissionPolicy } from "@openrho/core/permission/policy"
import { PermissionSaved } from "@openrho/core/permission/saved"
import { McpTool } from "@openrho/core/tool/mcp"
import { Document } from "@openrho/schema/config"
import type { Guard as GuardSchema } from "@openrho/schema/guard"
import { Effect, Layer } from "effect"
import { emptyMcp } from "../fixture/mcp"

type Rule = { action: string; resource: string; effect: "allow" | "ask" | "deny" }
const rule = (action: string, effect: Rule["effect"], resource = "*"): Rule => ({ action, resource, effect })

/** A computer with these connectors: its settings, its standing yeses and what it told the windows. */
function computer(
  names: readonly string[],
  rules: Rule[] = [],
  always: readonly (readonly [string, string])[] = [],
  written: readonly string[] = [],
) {
  const servers = Object.fromEntries(written.map((name) => [name, { type: "remote", url: "http://127.0.0.1:9" }]))
  let grants: GuardSchema.Grant[] = []
  let saved = always.map(([action, resource], index) => ({ id: `psv_${index}`, action, resource }))
  const told: unknown[] = []
  const place = Layer.mergeAll(
    Layer.mock(Config.Service, {
      entries: () =>
        Effect.sync(() => [
          new Document({ type: "document", info: { permissions: [...rules], mcp: { servers } } as Document["info"] }),
        ]),
      // As the settings file is written: a rule that is there already moves to the end.
      update: (patch) =>
        Effect.sync(() => {
          for (const next of patch.permissions ?? [])
            rules = [
              ...rules.filter(
                (item) => JSON.stringify(item) !== JSON.stringify(rule(next.action, next.effect, next.resource)),
              ),
              rule(next.action, next.effect, next.resource),
            ]
        }),
    }),
    Layer.succeed(Mcp.Service, {
      ...emptyMcp,
      servers: () =>
        Effect.succeed(
          names.map((name) => ({ name: Mcp.ServerName.make(name), status: { status: "connected" as const } })),
        ),
    }),
    Layer.mock(PermissionSaved.Service, {
      list: () => Effect.sync(() => saved as unknown as readonly PermissionSaved.Info[]),
      remove: (id) => Effect.sync(() => void (saved = saved.filter((row) => row.id !== id))),
    }),
    Layer.mock(Guard.Service, {
      off: false,
      told: () => true,
      grants: () => Effect.sync(() => grants),
      connector: (server, allowed) =>
        Effect.sync(() => {
          grants = allowed ? [{ key: `connector:${server}` } as GuardSchema.Grant] : []
        }),
    }),
    Layer.mock(Bus.Service, {
      publish: (definition: { type: string }, data: unknown) =>
        Effect.sync(() => void told.push([definition.type, data])),
    } as never),
  )
  const run = <A, E>(effect: Effect.Effect<A, E, Layer.Success<typeof place>>) =>
    Effect.runPromise(effect.pipe(Effect.provide(place)))
  // The agent that comes with OpenRho may use everything; the person's rules come after that.
  const engine = (server: string, tool: string) =>
    PermissionPolicy.evaluate(
      PermissionPolicy.fromRules([rule("*", "allow"), ...rules]),
      McpTool.name(server, tool),
      "*",
    ).effect
  const reads = (server: string) =>
    PermissionPolicy.evaluate(
      PermissionPolicy.fromRules([rule("*", "allow"), ...rules]),
      "openrho_read_mcp_resource",
      `${server}:inbox`,
    ).effect
  return {
    told,
    rules: () => rules,
    engine,
    reads,
    saved: () => saved.map((row) => `${row.action} ${row.resource}`),
    choose: (server: string, may: McpMay.Choice) => run(McpMay.choose(server, may)),
    list: () =>
      run(
        McpMay.list().pipe(
          Effect.map((all) => Object.fromEntries(all.map((item): [string, string] => [item.name, item.may]))),
        ),
      ),
  }
}

test("each choice is what the row says and what the engine does, for tools and for what it brings to read", async () => {
  const here = computer(["mail", "files"])
  expect(await here.list()).toEqual({ mail: "reads", files: "reads" })
  for (const [may, effect] of [
    ["never", "deny"],
    ["ask", "ask"],
    ["allow", "allow"],
    ["never", "deny"],
  ] as const) {
    await here.choose("mail", may)
    expect(await here.list()).toEqual({ mail: may, files: "reads" })
    expect([may, here.engine("mail", "find"), here.reads("mail")]).toEqual([may, effect, effect])
    expect([here.engine("files", "find"), here.reads("files")]).toEqual(["allow", "allow"])
  }
  expect(here.told).toHaveLength(4)
  expect(here.told[0]).toEqual(["mcp.status.changed", { server: "mail" }])
})

test("a connector whose name begins with another's keeps what was chosen for it", async () => {
  const here = computer(
    ["mail", "mail_extra", "mail_shop", "mail_part"],
    [rule("mail_shop_*", "ask"), rule("mail_part_*", "deny"), rule("mail_part_find", "ask")],
  )
  const before = { mail_extra: "reads", mail_shop: "ask", mail_part: "reads" }
  expect(await here.list()).toEqual({ mail: "reads", ...before })
  await here.choose("mail", "never")
  expect(await here.list()).toEqual({ mail: "never", ...before })
  expect(here.engine("mail", "find")).toBe("deny")
  expect(here.engine("mail_extra", "find")).toBe("allow")
  expect(here.engine("mail_shop", "find")).toBe("ask")
  expect([here.engine("mail_part", "find"), here.engine("mail_part", "delete")]).toEqual(["ask", "deny"])
})

test("a row says Never exactly when the engine refuses, whoever wrote the rule", async () => {
  const here = computer(["my.mail", "mail_extra"], [rule("mail_*", "deny")])
  expect(await here.list()).toEqual({ "my.mail": "reads", mail_extra: "never" })
  expect(here.engine("mail_extra", "find")).toBe("deny")
  await here.choose("my.mail", "never")
  expect(await here.list()).toEqual({ "my.mail": "never", mail_extra: "never" })
  expect(here.engine("my.mail", "find")).toBe("deny")
  expect(await computer(["mail"], [rule("*", "deny")]).list()).toEqual({ mail: "never" })
  expect(await computer(["mail"], [rule("mail_delete", "deny")]).list()).toEqual({ mail: "reads" })
})

test("every earlier Always about it is taken back, and no one else's", async () => {
  const here = computer(
    ["mail", "mail_extra"],
    [],
    [
      ["mail_find", "*"],
      ["mail_extra_find", "*"],
      ["openrho_read_mcp_resource", "mail:*"],
      ["openrho_read_mcp_resource", "mail_extra:*"],
      ["shell", "git status"],
    ],
  )
  await here.choose("mail", "ask")
  expect(here.saved()).toEqual(["mail_extra_find *", "openrho_read_mcp_resource mail_extra:*", "shell git status"])
})

test("one that was only just written, or is switched off, can be chosen for too", async () => {
  const here = computer(["mail"], [], [], ["my.notes"])
  await here.choose("my.notes", "ask")
  expect(here.rules()).toContainEqual(rule("my_notes_*", "ask"))
  expect(here.rules()).toContainEqual(rule("openrho_read_mcp_resource", "ask", "my.notes:*"))
})

test("a connector that is gone is said to be gone, and nothing is written", async () => {
  const here = computer(["mail"])
  expect(await here.choose("notes", "never").catch(String)).toContain("MCP server not found: notes")
  expect(await here.list()).toEqual({ mail: "reads" })
  expect(here.told).toEqual([])
})
