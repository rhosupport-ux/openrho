export * as Mcp from "./mcp.js"

import { Schema } from "effect"
import { NonNegativeInt, optional, PositiveInt } from "./schema.js"
import { IntegrationID } from "./integration-id.js"

export class TimeoutConfig extends Schema.Class<TimeoutConfig>("Mcp.TimeoutConfig")({
  startup: PositiveInt.pipe(optional).annotate({
    description: "Maximum time in milliseconds to establish and initialize the MCP server.",
  }),
  catalog: PositiveInt.pipe(optional).annotate({
    description: "Maximum time in milliseconds to wait for MCP discovery requests such as tools/list and prompts/list.",
  }),
  execution: PositiveInt.pipe(optional).annotate({
    description: "Maximum time in milliseconds to wait for MCP tool and prompt execution.",
  }),
  idle: NonNegativeInt.pipe(optional).annotate({
    description:
      "How long in milliseconds a local server keeps running without being used. It then stops and starts again by itself at the next use, so what it only held in memory is gone. 10 minutes by default, an hour for one that drives a browser page, lets a chat choose the project or starts processes and connections. 0 keeps it running.",
  }),
}) {}

export type Protocol = typeof Protocol.Type
export const Protocol = Schema.Literals(["legacy", "auto", "2026-07-28"]).annotate({
  identifier: "Mcp.Protocol",
  description:
    'MCP protocol negotiation. "auto" (default) probes for the 2026-07-28 revision and falls back to legacy when the server does not support it. "legacy" opens with the initialize handshake and speaks protocol revisions up to 2025-11-25. "2026-07-28" requires that revision and fails otherwise.',
})

export class LocalConfig extends Schema.Class<LocalConfig>("Mcp.LocalConfig")({
  type: Schema.Literal("local"),
  command: Schema.String.pipe(Schema.Array),
  cwd: Schema.String.pipe(optional).annotate({
    description: "Working directory for the MCP server process. Relative paths resolve from the workspace directory.",
  }),
  environment: Schema.Record(Schema.String, Schema.String).pipe(optional),
  disabled: Schema.Boolean.pipe(optional),
  codemode: Schema.Boolean.pipe(optional).annotate({
    description: "Expose this server's tools through Code Mode. Defaults to true.",
  }),
  timeout: TimeoutConfig.pipe(optional),
  protocol: Protocol.pipe(optional),
  pool: Schema.Boolean.pipe(optional).annotate({
    description:
      'Run this server once instead of once per directory. By default a server from your own settings runs once on this computer, in your home folder, and one from a project\'s settings once per project, in the folder that holds those settings; files it writes beside itself land there. One that asks for the project\'s folder, drives a browser page, lets a chat choose the project, starts processes and connections or has a relative "cwd" keeps one per directory. Set false to run one in every directory that uses it.',
  }),
}) {}

export class OAuthConfig extends Schema.Class<OAuthConfig>("Mcp.OAuthConfig")({
  client_id: Schema.String.pipe(optional),
  client_secret: Schema.String.pipe(optional),
  scope: Schema.String.pipe(optional),
  callback_port: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 65535 })).pipe(optional),
  redirect_uri: Schema.String.pipe(optional),
  auth_server_metadata_url: Schema.String.pipe(optional).annotate({
    description:
      "URL of the OAuth or OpenID Connect authorization server metadata document. Set when the MCP server does not publish protected resource metadata that names its authorization server.",
  }),
}) {}

export class RemoteConfig extends Schema.Class<RemoteConfig>("Mcp.RemoteConfig")({
  type: Schema.Literal("remote"),
  url: Schema.String,
  headers: Schema.Record(Schema.String, Schema.String).pipe(optional),
  oauth: Schema.Union([OAuthConfig, Schema.Literal(false)]).pipe(optional),
  identity: Schema.String.pipe(optional).annotate({
    description:
      "ID of an entry in `identities` whose token is sent as `Authorization: Bearer <token>`, instead of the server's own OAuth. Requires the identities flag.",
  }),
  disabled: Schema.Boolean.pipe(optional),
  codemode: Schema.Boolean.pipe(optional).annotate({
    description: "Expose this server's tools through Code Mode. Defaults to true.",
  }),
  timeout: TimeoutConfig.pipe(optional),
  protocol: Protocol.pipe(optional),
  pool: Schema.Boolean.pipe(optional).annotate({
    description:
      'Share one connection to this server across every directory that configures it identically, instead of one per directory. Only connections that negotiate the 2026-07-28 revision are shared; an unset "protocol" becomes "auto", and "legacy" never shares. Defaults to true.',
  }),
}) {}

export const ServerConfig = Schema.Union([LocalConfig, RemoteConfig]).pipe(Schema.toTaggedUnion("type"))
export type ServerConfig = typeof ServerConfig.Type

const Connected = Schema.Struct({ status: Schema.Literal("connected") }).annotate({
  identifier: "Mcp.Status.Connected",
})
const Pending = Schema.Struct({ status: Schema.Literal("pending") }).annotate({
  identifier: "Mcp.Status.Pending",
})
const Disabled = Schema.Struct({ status: Schema.Literal("disabled") }).annotate({
  identifier: "Mcp.Status.Disabled",
})
const Failed = Schema.Struct({ status: Schema.Literal("failed"), error: Schema.String }).annotate({
  identifier: "Mcp.Status.Failed",
})
const NeedsAuth = Schema.Struct({ status: Schema.Literal("needs_auth"), error: Schema.String }).annotate({
  identifier: "Mcp.Status.NeedsAuth",
})

export type Status = typeof Status.Type
export const Status = Schema.Union([Connected, Pending, Disabled, Failed, NeedsAuth]).pipe(
  Schema.toTaggedUnion("status"),
)

/**
 * An MCP Events subscription: `pending` until its server confirms the stream, `active` while it does, and `ended` when
 * the server terminated or rejected it, or no longer offers events. Pending covers a server that is not connected.
 * Experimental: MCP Events is a draft extension; may change without compatibility guarantees.
 */
export const SubscriptionStatus = Schema.Union([
  Schema.Struct({ status: Schema.Literal("pending") }),
  Schema.Struct({ status: Schema.Literal("active") }),
  Schema.Struct({ status: Schema.Literal("ended"), reason: Schema.Literal("unavailable") }),
  Schema.Struct({
    status: Schema.Literal("ended"),
    reason: Schema.Literals(["terminated", "rejected"]),
    error: Schema.Struct({ code: Schema.Number, message: Schema.String }),
  }),
]).annotate({ identifier: "Mcp.SubscriptionStatus" })
export type SubscriptionStatus = typeof SubscriptionStatus.Type

/** What the person chose for a connector: "allow" works unasked, "ask" asks before each use, "never" is not used. */
export const Choice = Schema.Literals(["allow", "ask", "never"]).annotate({ identifier: "Mcp.Choice" })
export type Choice = typeof Choice.Type

/** "reads" holds until the person chooses: it reads freely and asks before a change. */
export const May = Schema.Literals(["allow", "ask", "never", "reads"]).annotate({ identifier: "Mcp.May" })
export type May = typeof May.Type

export interface Server extends Schema.Schema.Type<typeof Server> {}
export const Server = Schema.Struct({
  name: Schema.String,
  status: Status,
  // Display title from the connected server's `serverInfo.title`; absent while disconnected or when not provided.
  title: optional(Schema.String),
  // Set for remote servers registered as OAuth integrations; lets clients act on the right integration
  // without matching by name, which could collide with provider or plugin integrations.
  integrationID: optional(IntegrationID),
  // Where a remote server is reached, without its path or query, which can hold a key. Absent for a local one.
  origin: optional(Schema.String),
  // How many tools it brings, once it said so.
  tools: optional(Schema.Finite),
  // What the person lets it do; set where a list is read over the API.
  may: optional(May),
}).annotate({ identifier: "Mcp.Server" })

export interface Resource extends Schema.Schema.Type<typeof Resource> {}
export const Resource = Schema.Struct({
  server: Schema.String,
  name: Schema.String,
  uri: Schema.String,
  description: optional(Schema.String),
  mimeType: optional(Schema.String),
}).annotate({ identifier: "Mcp.Resource" })

export interface ResourceTemplate extends Schema.Schema.Type<typeof ResourceTemplate> {}
export const ResourceTemplate = Schema.Struct({
  server: Schema.String,
  name: Schema.String,
  uriTemplate: Schema.String,
  description: optional(Schema.String),
  mimeType: optional(Schema.String),
}).annotate({ identifier: "Mcp.ResourceTemplate" })

export interface ResourceCatalog extends Schema.Schema.Type<typeof ResourceCatalog> {}
export const ResourceCatalog = Schema.Struct({
  resources: Schema.Array(Resource),
  templates: Schema.Array(ResourceTemplate),
}).annotate({ identifier: "Mcp.ResourceCatalog" })

const Meta = Schema.Record(Schema.String, Schema.Json)

export const ResourceContentPart = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("text"),
    uri: Schema.String,
    text: Schema.String,
    mimeType: optional(Schema.String),
    _meta: optional(Meta),
  }),
  Schema.Struct({
    type: Schema.Literal("blob"),
    uri: Schema.String,
    blob: Schema.String,
    mimeType: optional(Schema.String),
    _meta: optional(Meta),
  }),
]).pipe(Schema.toTaggedUnion("type"), Schema.annotate({ identifier: "Mcp.ResourceContentPart" }))
export type ResourceContentPart = typeof ResourceContentPart.Type

export interface ResourceContent extends Schema.Schema.Type<typeof ResourceContent> {}
export const ResourceContent = Schema.Struct({
  server: Schema.String,
  uri: Schema.String,
  contents: Schema.Array(ResourceContentPart),
}).annotate({ identifier: "Mcp.ResourceContent" })

/** The person's own apps the app has a card for, by their name at the connector. */
export const PersonalApp = Schema.Literals(["gmail", "googlecalendar", "googledrive", "slack", "github", "notion", "canva"])
export type PersonalApp = typeof PersonalApp.Type

/** One of the person's apps at a connector: connected, or the page where they say yes. */
export type AppConnection = typeof AppConnection.Type
export const AppConnection = Schema.Struct({
  app: Schema.String,
  status: Schema.Literals(["active", "none", "initiated", "failed"]),
  url: optional(Schema.String),
}).annotate({ identifier: "Mcp.AppConnection" })

/** The MCP Apps extension, which servers check before attaching views to their tools. */
export const APP_EXTENSION = "io.modelcontextprotocol/ui"
/** The type of an MCP App's view, an HTML document. */
export const APP_MIME = "text/html;profile=mcp-app"

/** A tool result as an MCP App's view receives it, with the server's own content blocks. */
export interface AppCallResult extends Schema.Schema.Type<typeof AppCallResult> {}
export const AppCallResult = Schema.Struct({
  isError: Schema.Boolean,
  content: Schema.Array(Meta),
  structuredContent: optional(Schema.Json),
  _meta: optional(Meta),
}).annotate({ identifier: "Mcp.AppCallResult" })

/** One of the person's connectors as a chat of the Chat side has it: off until it is turned on there. */
export interface ChatConnector extends Schema.Schema.Type<typeof ChatConnector> {}
export const ChatConnector = Schema.Struct({
  server: Schema.String,
  name: Schema.String,
  does: optional(Schema.String),
  /** Only a connected one can be used. */
  connected: Schema.Boolean,
  on: Schema.Boolean,
  /** What its tools add to every step while it is on. */
  tokens: Schema.Finite,
}).annotate({ identifier: "Mcp.ChatConnector" })
