export * as Config from "./config.js"

import { Schema } from "effect"
import { ephemeral, inventory } from "./event.js"
import { Mcp } from "./mcp.js"
import { Permission } from "./permission.js"
import { Provider } from "./provider.js"
import { AbsolutePath, optional, PositiveInt } from "./schema.js"
import { ConfigAgent } from "./config/agent.js"
import { ConfigMedia } from "./config/media.js"
import { ConfigCompaction } from "./config/compaction.js"
import { ConfigCommand } from "./config/command.js"
import { ConfigExperimental } from "./config/experimental.js"
import { ConfigFormatter } from "./config/formatter.js"
import { ConfigIdentity } from "./config/identity.js"
import { ConfigLSP } from "./config/lsp.js"
import { ConfigMCP } from "./config/mcp.js"
import { ConfigModel } from "./config/model.js"
import { ConfigPlugin } from "./config/plugin.js"
import { ConfigPolicy } from "./config/policy.js"
import { ConfigProvider } from "./config/provider.js"
import { ConfigReference } from "./config/reference.js"
import { ConfigWebSearch } from "./config/websearch.js"
import { ConfigToolOutput } from "./config/tool-output.js"
import { ConfigWatcher } from "./config/watcher.js"
import { ConfigWarming } from "./config/warming.js"
import { ConfigWorktree } from "./config/worktree.js"

export class Info extends Schema.Class<Info>("Config.Info")({
  $schema: optional(Schema.String).annotate({
    description: "JSON schema reference for configuration validation",
  }),
  shell: Schema.String.pipe(optional).annotate({
    description: "Default shell to use for terminal and shell tool execution",
  }),
  model: ConfigModel.Selection.pipe(optional).annotate({
    description: "Default model to use when no session or agent model is selected",
  }),
  default_agent: Schema.String.pipe(optional).annotate({
    description: "Default primary agent to use when no session agent is selected",
  }),
  update: Schema.Literals(["disable", "notify", "auto"]).pipe(optional).annotate({
    description: "Disable updates, notify when one is available, or install updates automatically",
  }),
  share: Schema.Literals(["manual", "auto", "disabled"]).pipe(optional).annotate({
    description: "Control whether sessions may be shared manually, automatically, or not at all",
  }),
  enterprise: Schema.Struct({
    url: Schema.String.pipe(optional),
  })
    .pipe(optional)
    .annotate({
      description: "Enterprise sharing service configuration",
    }),
  username: Schema.String.pipe(optional).annotate({
    description: "Username displayed in conversations and used for telemetry identity",
  }),
  timezone: Schema.String.pipe(optional).annotate({
    description: "IANA time zone for schedules, e.g. America/Los_Angeles. Defaults to the server's local zone",
  }),
  automations: Schema.Boolean.pipe(optional).annotate({
    description:
      "Run prompts, shell commands or Code Mode actions on a timer, on a cron schedule, or on push events from connected MCP servers. Defaults to true; set false to disable.",
  }),
  permissions: Permission.Ruleset.pipe(optional).annotate({
    description: "Ordered tool permission rules applied to agent tool use",
  }),
  policies: ConfigPolicy.Info.pipe(Schema.Array, optional).annotate({
    description: "Ordered policies controlling access to providers, tools, and integrations",
  }),
  agents: Schema.Record(Schema.String, ConfigAgent.Info).pipe(optional).annotate({
    description: "Named built-in agent overrides and custom agent definitions",
  }),
  snapshots: Schema.Boolean.pipe(optional).annotate({
    description: "Enable snapshots used for undo and revert behavior",
  }),
  watcher: ConfigWatcher.Info.pipe(optional).annotate({
    description: "Filesystem watcher configuration",
  }),
  formatter: ConfigFormatter.Info.pipe(optional).annotate({
    description: "Enable built-in formatters or configure formatter overrides",
  }),
  lsp: ConfigLSP.Info.pipe(optional).annotate({
    description: "Enable built-in language servers or configure server overrides",
  }),
  media: ConfigMedia.Info.pipe(optional).annotate({
    description: "Media processing configuration",
  }),
  tool_output: ConfigToolOutput.Info.pipe(optional).annotate({
    description: "Tool output truncation thresholds",
  }),
  mcp: ConfigMCP.Info.pipe(optional).annotate({
    description: "MCP server configuration",
  }),
  compaction: ConfigCompaction.Info.pipe(optional).annotate({
    description: "Conversation compaction behavior",
  }),
  skills: Schema.String.pipe(Schema.Array, optional).annotate({
    description: "Additional paths or URLs to discover skills from",
  }),
  model_list_updates: Schema.Boolean.pipe(optional).annotate({
    description:
      "Keep the list of models and their prices up to date between releases, downloaded from models.rhobear.ai; nothing about you is sent. A project folder's file doesn't count. Defaults to true; set false to use the list this version shipped with.",
  }),
  pick_skills: Schema.Boolean.pipe(optional).annotate({
    description:
      "Choose the skills that fit from what the person said and put them in the conversation. Defaults to true; set false to describe every skill to the model and let it load the ones it wants.",
  }),
  next_asks: Schema.Boolean.pipe(optional).annotate({
    description:
      "Suggest what to ask next on an empty page, made from the person's last chat with a small model. Defaults to true; set false to ask for nothing and throw the kept suggestions away.",
  }),
  commands: Schema.Record(Schema.String, ConfigCommand.Info).pipe(optional).annotate({
    description: "Named slash command definitions",
  }),
  instructions: Schema.String.pipe(Schema.Array, optional).annotate({
    description: "Additional paths or URLs supplying ambient instructions",
  }),
  references: ConfigReference.Info.pipe(optional).annotate({
    description: "Named local directories or Git repositories available as external context",
  }),
  websearch: ConfigWebSearch.Selection.pipe(optional).annotate({
    description: "Web search provider selection",
  }),
  plugins: ConfigPlugin.Plugins.pipe(optional).annotate({
    description: "Ordered plugin enablement directives and external package declarations",
  }),
  worktree: ConfigWorktree.Info.pipe(optional).annotate({
    description: "Directory defaults for local worktree creation",
  }),
  warming: ConfigWarming.Warming.pipe(optional).annotate({
    description: "Keep recently active sessions warm with transient model requests (default: false)",
  }),
  providers: Schema.Record(Schema.String, ConfigProvider.Info).pipe(optional),
  identities: Schema.Record(Schema.String, ConfigIdentity.Info).pipe(optional).annotate({
    description:
      "Named ways to get a token from a company identity provider, which providers and remote MCP servers name in `identity`. Requires the identities flag.",
  }),
  experimental: ConfigExperimental.Info.pipe(optional),
}) {}

const AgentPatch = Schema.Struct({
  model: Schema.NullOr(ConfigModel.Short).pipe(optional),
})

// A connector the app may save by itself: a web address and nothing else, never a program to run.
const ConnectorPatch = Schema.Struct({
  type: Schema.Literal("remote"),
  url: Schema.String.check(Schema.isPattern(/^https:\/\/[^\s]+$/u)),
})

export const Patch = Schema.Struct({
  shell: Schema.NullOr(Schema.String).pipe(optional),
  model: Schema.NullOr(ConfigModel.Short).pipe(optional).annotate({
    description: "The default model, as provider/model, or null to take it out of the file",
  }),
  default_agent: Schema.NullOr(Schema.String).pipe(optional).annotate({
    description: "The default main agent, by its name, or null to take it out of the file",
  }),
  websearch: Schema.NullOr(ConfigWebSearch.Selection).pipe(optional).annotate({
    description: "The web search provider, false for off, or null to take it out of the file",
  }),
  timezone: Schema.NullOr(Schema.String).pipe(optional).annotate({
    description: "The IANA time zone, or null to take it out of the file",
  }),
  agents: Schema.Record(Schema.NonEmptyString, AgentPatch).pipe(optional),
  mcp: Schema.Struct({
    servers: Schema.Record(
      Schema.NonEmptyString,
      Schema.NullOr(Schema.Union([Schema.Boolean, ConnectorPatch])),
    ).annotate({
      description:
        "Connectors to add, to turn off or on again, or null to remove one. A name already in the document is left as it is. Off is a policy that denies the connector; its entry stays.",
    }),
  }).pipe(optional),
  providers: Schema.Record(
    Schema.String.check(Schema.isPattern(/^[^*?\s]+$/u)),
    Schema.NullOr(Schema.Union([Schema.Boolean, Provider.Named, Provider.Own])),
  )
    .pipe(optional)
    .annotate({
      description:
        "Providers to turn off or on again, or null to take a provider's entry out of the document. Off is a policy that denies the provider; its key and its entry stay. An address adds a provider of the person's own, or changes its entry; the key goes to the key store, never here. A model adds one model's name under the provider, or takes it out, and touches nothing else.",
    }),
  plugins: Schema.Record(Schema.NonEmptyString, Schema.Boolean).pipe(optional).annotate({
    description:
      "Plugins to turn off or on again, by the package or folder their entry names. Off is a policy that denies the plugin; its entry stays.",
  }),
  // Rules added after the ones already there; a patched rule that is already in the file moves to the end.
  permissions: Permission.Ruleset.pipe(optional),
  skills: Schema.Record(Schema.String.check(Schema.isPattern(/^[^*?\s]+$/u)), Schema.Boolean)
    .pipe(optional)
    .annotate({
      description:
        "Skill IDs to turn on or off. Off is a permission rule that denies the skill; no other rule changes.",
    }),
  model_list_updates: Schema.NullOr(Schema.Boolean).pipe(optional),
  pick_skills: Schema.NullOr(Schema.Boolean).pipe(optional),
  next_asks: Schema.NullOr(Schema.Boolean).pipe(optional),
  compaction: Schema.Struct({
    at: Schema.Record(Schema.NonEmptyString, Schema.NullOr(PositiveInt)).annotate({
      description: 'When one model\'s chats are summed up, in tokens, by "provider/model". Null takes the choice back.',
    }),
  }).pipe(optional),
  experimental: Schema.Struct({
    mcp_apps: Schema.NullOr(Schema.Boolean).pipe(optional),
    env_secrets: Schema.NullOr(Schema.Boolean).pipe(optional),
  }).pipe(optional),
}).annotate({ identifier: "Config.Patch" })
export interface Patch extends Schema.Schema.Type<typeof Patch> {}

/** One entry of a settings file, to be taken out of it. */
export const TakeOut = Schema.Struct({
  path: Schema.NonEmptyString.annotate({ description: "The settings file, as `config.get` names it." }),
  kind: Schema.Literals(["provider", "connector", "plugin"]),
  id: Schema.NonEmptyString,
}).annotate({ identifier: "Config.TakeOut" })
export interface TakeOut extends Schema.Schema.Type<typeof TakeOut> {}

export const TakenOut = Schema.Struct({
  copy: Schema.String.annotate({ description: "Where the file as it was before is kept." }),
}).annotate({ identifier: "Config.TakenOut" })
export interface TakenOut extends Schema.Schema.Type<typeof TakenOut> {}

/** A settings file OpenRho could not read, by path and the line of its first mistake. Never any of its text. */
export const Problem = Schema.Struct({
  path: Schema.NonEmptyString,
  line: PositiveInt,
}).annotate({ identifier: "Config.Problem" })
export interface Problem extends Schema.Schema.Type<typeof Problem> {}

/** A provider another program on this computer has, or a key in its environment. Never the key itself. */
export const FoundProvider = Schema.Struct({
  id: Schema.NonEmptyString,
  name: optional(Schema.String),
  from: Schema.Literals(["opencode", "env"]),
  /** The settings file it stands in. */
  path: optional(Schema.String),
  /** The name of the variable that holds the key. */
  env: optional(Schema.String),
  models: Schema.Int,
}).annotate({ identifier: "Config.FoundProvider" })
export interface FoundProvider extends Schema.Schema.Type<typeof FoundProvider> {}

export const Bring = Schema.Struct({ id: Schema.NonEmptyString }).annotate({ identifier: "Config.Bring" })
export interface Bring extends Schema.Schema.Type<typeof Bring> {}

/** Something of the person's own that runs or answers: only the person at the computer saves one. */
export const Save = Schema.Union([
  Schema.Struct({ kind: Schema.Literal("connector"), id: Schema.NonEmptyString, config: Mcp.ServerConfig }),
  Schema.Struct({ kind: Schema.Literal("plugin"), id: Schema.NonEmptyString }),
]).annotate({ identifier: "Config.Save" })
export type Save = typeof Save.Type

export class Document extends Schema.Class<Document>("Config.Document")({
  type: Schema.Literal("document"),
  path: AbsolutePath.pipe(optional),
  // Set on the one file config updates are written to.
  writable: Schema.Boolean.pipe(optional),
  info: Info,
}) {}

export class Directory extends Schema.Class<Directory>("Config.Directory")({
  type: Schema.Literal("directory"),
  path: AbsolutePath,
  /** For a folder somebody else may have written: only these files in it may start by themselves. */
  starts: Schema.String.pipe(Schema.Array, optional),
}) {}

export const Entry = Schema.Union([Document, Directory]).annotate({
  identifier: "Config.Entry",
})
export type Entry = typeof Entry.Type

const Updated = ephemeral({
  type: "config.updated",
  schema: {},
})

export const Event = { Updated, Definitions: inventory(Updated) }
