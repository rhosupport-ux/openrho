export * as AppConnections from "./app-connections.js"

import { Mcp as McpSchema } from "@openrho/schema/mcp"
import { Effect, Option, Schema } from "effect"
import { Mcp } from "./index.js"

/** Starts a connection for each app it is given that has none, and answers the link. */
const START = "COMPOSIO_MANAGE_CONNECTIONS"

/** Its catalogue search only reads, and says which of the apps it speaks of are connected. */
const LOOK = "COMPOSIO_SEARCH_TOOLS"

/** The page a person says yes on. A connector's answer never opens another one. */
const PAGE = "https://connect.composio.dev"

/** Composio's tools that only look in its own catalogue. */
const CATALOGUE = new Set([LOOK, "COMPOSIO_GET_TOOL_SCHEMAS", "COMPOSIO_WAIT_FOR_CONNECTIONS"])

/**
 * Why a call into the person's own apps asks every time, or nothing when a lasting yes may be offered. Composio runs
 * every action through one tool, reading and sending mixed in one call, so only its catalogue is told apart. Zapier has
 * a tool for each action, which says whether it only reads.
 */
export function asksEveryTime(tool: Pick<Mcp.Tool, "name" | "annotations" | "url">) {
  // A trailing dot is the same host to DNS, but the URL parser keeps it; drop it before telling the connector apart.
  const host = (tool.url ? URL.parse(tool.url)?.hostname : undefined)?.replace(/\.$/, "")

  if (host === "connect.composio.dev" ? CATALOGUE.has(tool.name) : tool.annotations?.readOnlyHint === true) return

  if (host !== "connect.composio.dev" && host !== "mcp.zapier.com") return

  return "This asks every time: it can send, change or delete in your apps, and can’t be told apart from reading."
}

const Answer = Schema.Struct({
  successful: Schema.optional(Schema.Boolean),
  data: Schema.Struct({
    results: Schema.Record(
      Schema.String,
      Schema.Struct({
        status: Schema.optional(Schema.String),
        redirect_url: Schema.optional(Schema.NullOr(Schema.String)),
      }),
    ),
  }),
})

const Looked = Schema.Struct({
  successful: Schema.optional(Schema.Boolean),
  data: Schema.Struct({
    toolkit_connection_statuses: Schema.Array(
      Schema.Struct({ toolkit: Schema.String, has_active_connection: Schema.Boolean }),
    ),
  }),
})

const decodeLooked = Schema.decodeUnknownOption(Looked)
const decodeLookedText = Schema.decodeUnknownOption(Schema.fromJsonString(Looked))
const decode = Schema.decodeUnknownOption(Answer)
const decodeText = Schema.decodeUnknownOption(Schema.fromJsonString(Answer))

const page = (url: string | null | undefined) => {
  const parsed = url ? URL.parse(url) : null

  return parsed?.origin === PAGE && !parsed.username && !parsed.password ? parsed.href : undefined
}

/** One row for each app asked about, or nothing when the answer cannot be read. Only its "active" is connected. */
export function read(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- a connector's answer is parsed here
  value: unknown,
  apps: readonly string[],
): McpSchema.AppConnection[] | undefined {
  const answer = Option.getOrUndefined(Option.orElse(decode(value), () => decodeText(value)))

  // A failed call can still carry stale data; never take that for a connection.
  if (!answer || answer.successful === false) return

  return apps.map((app) => {
    const row = answer.data.results[app]

    if (row?.status?.toLowerCase() === "active") return { app, status: "active" }
    // No connection was made: not a refusal, and nothing to wait for.
    if (row?.status?.toLowerCase() === "none") return { app, status: "none" }
    const url = page(row?.redirect_url)

    return row?.status?.toLowerCase() === "initiated" && url
      ? { app, status: "initiated", url }
      : { app, status: "failed" }
  })
}

/** One row for each app asked about that the search speaks of, or nothing when the answer cannot be read. */
export function readLook(
  // oxlint-disable-next-line anti-slop/no-unknown-parameters -- a connector's answer is parsed here
  value: unknown,
  apps: readonly string[],
): McpSchema.AppConnection[] | undefined {
  const answer = Option.getOrUndefined(Option.orElse(decodeLooked(value), () => decodeLookedText(value)))

  if (answer?.successful === false) return

  return answer?.data.toolkit_connection_statuses.flatMap((row) =>
    apps.includes(row.toolkit)
      ? [{ app: row.toolkit, status: row.has_active_connection ? ("active" as const) : ("none" as const) }]
      : [],
  )
}

const call = Effect.fnUntraced(function* (
  server: string,
  name: string,
  args: Record<string, unknown>,
  parse: (value: unknown) => McpSchema.AppConnection[] | undefined,
) {
  const mcp = yield* Mcp.Service
  const result = yield* mcp.callTool({ server, name, args })
  const text = result.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n")
  const rows = result.isError ? undefined : (parse(result.structured) ?? parse(text))

  if (rows) return rows

  return yield* new Mcp.ToolCallError({
    server: Mcp.ServerName.make(server),
    tool: name,
    message: "The connector's answer could not be read",
  })
})

/** Whether these apps are connected at the person's connector. It only reads, so any screen may ask. */
export const look = Effect.fn("AppConnections.look")((server: string, apps: readonly string[]) =>
  call(
    server,
    LOOK,
    { queries: apps.map((app) => ({ use_case: `find something in ${app}` })), session: { generate_id: true } },
    (value) => readLook(value, apps),
  ),
)

/** Begins connecting these apps, with the page to say yes on. Only for the person's own click. */
export const start = Effect.fn("AppConnections.start")((server: string, apps: readonly string[]) =>
  call(server, START, { toolkits: [...apps] }, (value) => read(value, apps)),
)
