export * as McpMay from "./may.js"

import type { Guard } from "@openrho/schema/guard"
import type { Entry } from "@openrho/schema/config"
import { Mcp as McpSchema } from "@openrho/schema/mcp"
import { McpEvent } from "@openrho/schema/mcp-event"
import { Effect } from "effect"
import { Bus } from "../bus.js"
import { Config } from "../config.js"
import { Guard as GuardService } from "../guard.js"
import { PermissionSaved } from "../permission/saved.js"
import { normalizedName } from "../tool/runtime.js"
import { Mcp } from "./index.js"

/**
 * What a connector may do: chosen on its row in the window or on a phone, read by both and by the agent's own list.
 * One place writes it, so every door means the same by it.
 */
export type Choice = McpSchema.Choice
export type May = McpSchema.May

type Rule = { readonly action: string; readonly resource: string; readonly effect: "allow" | "ask" | "deny" }

const LIST = "openrho_list_mcp_resources"
const READ = "openrho_read_mcp_resource"
const EVENTS = ["openrho_list_mcp_events", "openrho_watch_mcp_event"]

/** What the names of its tools begin with (`McpTool.name`). */
const start = (server: string) => `${normalizedName({ name: server })}_`

/** The rule holds for every tool of the connector: its own `mail_*`, a wider one, or `ma_*` for `ma_il`. */
const whole = (rule: Rule, server: string) =>
  rule.resource === "*" && rule.action.endsWith("*") && start(server).startsWith(rule.action.slice(0, -1))

/** The connectors whose names begin with this one's: `mail_` also begins the tools of mail_extra. */
const longer = (server: string, names: readonly string[]) =>
  names.filter((name) => name !== server && start(name).startsWith(start(server)))

/** An action of this connector, not of one with a longer name. */
const own = (action: string, server: string, names: readonly string[]) =>
  action.startsWith(start(server)) && !longer(server, names).some((name) => action.startsWith(start(name)))

/** The last rule about it counts; a rule for one tool alone is no choice for all of it. */
export function of(
  server: string,
  names: readonly string[],
  rules: readonly Rule[],
  grants: readonly Guard.Grant[] = [],
): May {
  const last = rules.findLast((rule) => whole(rule, server) || own(rule.action, server, names))

  if (last?.effect === "deny" && whole(last, server)) return "never"

  if (grants.some((grant) => grant.key === `connector:${server}` && !grant.sessionID)) return "allow"

  return rules.findLast((rule) => whole(rule, server))?.effect === "ask" ? "ask" : "reads"
}

const EFFECT = { allow: "allow", ask: "ask", never: "deny", reads: "allow" } as const

/**
 * What it brings to read besides its tools is held to the same. A timer that waits for its events was asked about when
 * it was made: "ask" leaves it running, "never" ends it.
 */
const chosen = (server: string, may: May): Rule[] => [
  { action: `${start(server)}*`, resource: "*", effect: EFFECT[may] },
  { action: LIST, resource: server, effect: EFFECT[may] },
  { action: READ, resource: `${server}:*`, effect: EFFECT[may] },
  ...EVENTS.map((action) => ({ action, resource: server, effect: EFFECT[may === "never" ? may : "allow"] })),
]

const rulesOf = (entries: readonly Entry[]): readonly Rule[] =>
  entries.flatMap((entry) => (entry.type === "document" ? (entry.info.permissions ?? []) : []))

export const rules = Effect.fn("McpMay.rules")(function* () {
  return rulesOf(yield* (yield* Config.Service).entries())
})

/** The connectors, each with what it may do. */
export const list = Effect.fn("McpMay.list")(function* () {
  const now = yield* rules()
  const grants = yield* (yield* GuardService.Service).grants()

  const servers = yield* (yield* Mcp.Service).servers()
  const names = servers.map((server) => server.name)

  return servers.map((server) => ({ ...server, may: of(server.name, names, now, grants) }))
})

export const choose = Effect.fn("McpMay.choose")(function* (server: string, may: Choice) {
  const config = yield* Config.Service
  const saved = yield* PermissionSaved.Service
  const running = yield* list()
  const now = yield* rules()

  // One that was only just written, or is switched off, may not be among the servers.
  const written = new Set(
    (yield* config.entries()).flatMap((entry) =>
      entry.type === "document" ? Object.keys(entry.info.mcp?.servers ?? {}) : [],
    ),
  )
  running.forEach((item) => written.delete(item.name))

  const names = [...running.map((item) => item.name), ...written]
  const here = [...running, ...Array.from(written, (name) => ({ name, may: of(name, names, now) }))]

  if (!here.some((item) => item.name === server))
    return yield* new Mcp.NotFoundError({ server: Mcp.ServerName.make(server) })

  if (!config.update) return yield* Effect.die(new Error("Config updates are unavailable"))

  // The rule for all of it reaches the longer names too: what holds for those is written again behind it, the shorter first.
  const again = here
    .filter((item) => longer(server, names).includes(item.name))
    .toSorted((a, b) => a.name.length - b.name.length)
    .flatMap((item) => [...chosen(item.name, item.may), ...now.filter((rule) => own(rule.action, item.name, names))])

  yield* config.update({ permissions: [...chosen(server, may), ...again] }).pipe(Effect.orDie)

  // An "Always" on one of its cards would go on answering in the person's place.
  const about = (row: { readonly action: string; readonly resource: string }) =>
    own(row.action, server, names) ||
    (row.action === LIST && row.resource === server) ||
    (row.action === READ && row.resource.startsWith(`${server}:`))

  yield* Effect.forEach((yield* saved.list()).filter(about), (row) => saved.remove(row.id), { discard: true })
  yield* (yield* GuardService.Service).connector(server, may === "allow")
  // Every window and phone that shows it reads it again.
  yield* (yield* Bus.Service).publish(McpEvent.StatusChanged, { server })
})
