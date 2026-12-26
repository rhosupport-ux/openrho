export * as OpenRhoSettingsList from "./openrho-settings-list.js"

import { Info, type Patch } from "@openrho/schema/config"
import { ConfigModel } from "@openrho/schema/config/model"
import { ConfigWebSearch } from "@openrho/schema/config/websearch"
import { isRecord } from "@openrho/util/record"
import { Schema, SchemaAST } from "effect"

/** What this computer offers, so a value that cannot work is refused before anybody is asked. */
export interface Known {
  /** Chat models by "provider/model", with the name a person reads and the variants each offers. */
  readonly models: ReadonlyMap<string, { readonly name: string; readonly variants: readonly string[] }>
  /** Agents by id, with their mode: only a main agent can be the default. */
  readonly agents: ReadonlyMap<string, { readonly name: string; readonly mode: "subagent" | "primary" | "all" }>
  /** Web search providers by id, with the name a person reads. */
  readonly search: ReadonlyMap<string, string>
}

/**
 * A setting of the engine that the agent may read and change. The list is written by hand, and a name that is not on
 * it is changed by the person in Settings: this tool never takes a free path into the settings file.
 *
 * Only what `config.update` writes can be here. That is why no provider, key, connector, plugin, permission or
 * command that runs something is: those are not a setting's value, they are the person's own machine.
 */
export interface Setting {
  /** The name the agent says, and the only names `change` takes. */
  readonly name: string
  /** The name a person reads, where it is not the tool's own. */
  readonly title?: string
  /** Where it stands in `Config.Info`, one key at a time. */
  readonly path: readonly string[]
  /** What it does, in one plain sentence: the schema's own words where it has them. */
  readonly does: string
  /** What it can be, in the person's words. */
  readonly can: string
  /** The value as a person reads it. */
  readonly show: (value: unknown, known: Known) => string
  /** The schema's own decoding of a new value, which refuses one it cannot be. */
  readonly check: Schema.Codec<unknown, unknown, never, never>
  /** The value read out of a settings file, in the shape `change` takes it back. */
  readonly read: (value: unknown) => unknown
  /** How `config.update` writes it, keeping the person's file as it is. */
  readonly patch: (value: unknown) => Patch
  /** Why a value that decodes still cannot work here, in one sentence; nothing when it can. */
  readonly refuse?: (value: unknown, known: Known) => string | undefined
  /** The place in the window that shows the same value. */
  readonly where: string
}

/** The schema's own sentence for a field, which is the one a person reads. */
const words = (field: Schema.Top) => SchemaAST.resolveDescription(field.ast) ?? ""

/** `provider/model`, with its variant when it has one: the short form a settings file takes. */
const modelRef = (value: unknown) =>
  typeof value === "string"
    ? value
    : typeof value === "object" && value !== null && "providerID" in value && "model" in value
      ? `${String(value.providerID)}/${String(value.model)}${"variant" in value && typeof value.variant === "string" ? `#${value.variant}` : ""}`
      : undefined

/** The model by the name a person reads, or as it stands in the file where this computer does not know it. */
const modelName = (value: unknown, known: Known) => {
  const ref = modelRef(value)
  if (ref === undefined) return "the default"
  const [base, variant] = splitRef(ref)
  const name = known.models.get(base)?.name
  if (name === undefined) return ref
  return variant === undefined ? name : `${name} (${variant})`
}

/** Why a model cannot answer here; nothing when it can. */
const noModel = (value: unknown, known: Known) => {
  if (value === null) return undefined
  const [base, variant] = splitRef(value as string)
  const model = known.models.get(base)
  if (model === undefined) return `This computer does not offer the model ${base}.`
  if (variant !== undefined && !model.variants.includes(variant)) return `The model ${base} has no ${variant} variant.`
  return undefined
}

const model = (id: "title" | "general" | "explore", where: string, does: string): Setting => ({
  name: id === "title" ? "title_model" : `${id}_model`,
  path: ["agents", id, "model"],
  does,
  can: "a model as provider/model, or null for the default",
  show: modelName,
  check: Schema.NullOr(ConfigModel.Short),
  read: (value) => modelRef(value) ?? null,
  patch: (value) => ({ agents: { [id]: { model: value as string | null } } }),
  refuse: noModel,
  where,
})

/** The two parts of a model reference: the model, and its variant when it has one. */
const splitRef = (ref: string): readonly [string, string | undefined] => {
  const hash = ref.indexOf("#")
  return hash === -1 ? [ref, undefined] : [ref.slice(0, hash), ref.slice(hash + 1)]
}

/** Whether the engine's own formatter takes the zone. It throws on one it does not know, and there is no other test. */
const knownZone = (zone: string) => {
  try {
    Intl.DateTimeFormat("en", { timeZone: zone })
    return true
  } catch {
    return false
  }
}

const mainModel = (): Setting => ({
  name: "main_model",
  title: "Main model",
  path: ["model"],
  does: "The model that answers in a chat when the chat and its agent name none.",
  can: "a model as provider/model, or null for the default",
  show: modelName,
  check: Schema.NullOr(ConfigModel.Short),
  read: (value) => modelRef(value) ?? null,
  patch: (value) => ({ model: value as string | null }),
  refuse: noModel,
  where: "the model picker above a chat",
})

const mainAgent = (): Setting => ({
  name: "main_agent",
  title: "Main agent",
  path: ["default_agent"],
  does: "The agent that answers when a chat does not choose one.",
  can: "an agent's name, or null for the default",
  show: (value) => (typeof value === "string" ? value : "the default"),
  check: Schema.NullOr(Schema.String),
  read: (value) => (typeof value === "string" ? value : null),
  patch: (value) => ({ default_agent: value as string | null }),
  refuse: (value, known) => {
    if (value === null) return undefined
    const agent = known.agents.get(value as string)
    if (agent === undefined) return `There is no agent called ${value}.`
    if (agent.mode === "subagent") return `${value} is a helper, not a main agent.`
    return undefined
  },
  where: "the agent picker above a chat",
})

const webSearch = (): Setting => ({
  name: "web_search",
  title: "Web search",
  path: ["websearch"],
  does: "Which provider your agent searches the web with, and whether it searches at all.",
  can: 'false for off, { "provider": "a provider or random" }, or null for the default',
  show: (value, known) => {
    if (value === false) return "off"
    if (!isRecord(value) || typeof value.provider !== "string") return "the default"
    if (value.provider === "random") return "any provider"
    return known.search.get(value.provider) ?? value.provider
  },
  check: Schema.NullOr(ConfigWebSearch.Selection),
  // The file's value is already what `change` takes: false, or a provider. Keeping it as it is also keeps a change to
  // the same value from being asked again.
  read: (value) => value,
  patch: (value) => ({ websearch: value as ConfigWebSearch.Selection | null }),
  refuse: (value, known) => {
    if (value === null || value === false) return undefined
    const provider = isRecord(value) ? value.provider : undefined
    if (provider === "random") return undefined
    if (typeof provider !== "string" || !known.search.has(provider))
      return `There is no search provider called ${provider}.`
    return undefined
  },
  where: "Settings, General, Web search",
})

const timeZone = (): Setting => ({
  name: "time_zone",
  title: "Time zone",
  path: ["timezone"],
  does: "The time zone that automations and other schedules use.",
  can: "a time zone like Europe/Berlin, or null for this computer's own",
  show: (value) => (typeof value === "string" ? value : "this computer's own"),
  check: Schema.NullOr(Schema.String),
  read: (value) => (typeof value === "string" ? value : null),
  patch: (value) => ({ timezone: value as string | null }),
  refuse: (value) =>
    value === null || knownZone(value as string) ? undefined : `${value} is not a time zone this computer knows.`,
  where: "Automations, the times it shows",
})

export function settings(): readonly Setting[] {
  return [
    mainModel(),
    mainAgent(),
    webSearch(),
    timeZone(),
    {
      name: "pick_skills",
      path: ["pick_skills"],
      does: words(Info.fields.pick_skills),
      can: "true or false",
      show: (value) => (value === false ? "off" : "on"),
      check: Info.fields.pick_skills,
      read: (value) => value === true,
      patch: (value) => ({ pick_skills: value as boolean }),
      where: "Skills, under Places in the side bar",
    },
    {
      name: "model_list_updates",
      path: ["model_list_updates"],
      does: words(Info.fields.model_list_updates),
      can: "true or false",
      show: (value) => (value === false ? "off" : "on"),
      check: Info.fields.model_list_updates,
      read: (value) => value === true,
      patch: (value) => ({ model_list_updates: value as boolean }),
      where: "Settings, General, Keep the model list up to date",
    },
    model("title", "Settings, Models, Title model", "The model that names a chat when its title is made."),
    model("general", "Settings, Roles, General subagent", "The model the general subagent works with."),
    model("explore", "Settings, Roles, Explore subagent", "The model the explore subagent works with."),
  ]
}

/**
 * A setting of the window, which the engine cannot see. The tool never changes one: it answers with the address of
 * the page of Settings where the person changes it, which the window opens.
 */
export interface WindowSetting {
  readonly name: string
  readonly does: string
  readonly where: string
  /** The window's own address for that page. */
  readonly link?: string
  /** What the tool answers instead, where the page alone does not say it. */
  readonly says?: string
  /** What it can be, where the window's own words say it. */
  readonly can?: string
}

export const WINDOW_SETTINGS: readonly WindowSetting[] = [
  {
    name: "look",
    does: "How OpenRho looks: the colour scheme, the theme, the fonts and the size of things.",
    where: "Settings, Look",
    link: "/settings/appearance",
  },
  {
    name: "sounds",
    does: "Which sounds OpenRho plays when an agent finishes, asks something or fails.",
    where: "Settings, Notifications, Sounds",
    link: "/settings/notifications",
  },
  {
    name: "language",
    does: "The language the window speaks.",
    where: "Settings, Preferences, Language",
    link: "/settings/general/settings-language",
  },
  {
    name: "voice",
    does: "The voice OpenRho reads answers aloud with.",
    where: "Settings, Voice",
    link: "/settings/voice",
  },
  {
    name: "notices",
    does: "Which notices OpenRho shows on the desktop when an agent finishes, asks something or fails.",
    where: "Settings, Notifications",
    link: "/settings/notifications",
  },
  {
    name: "permissions",
    does: "Which tools your agent may use without asking you, and which it may not use at all.",
    where: "Settings, Permissions",
    link: "/settings/guard",
  },
  {
    name: "guard",
    does: "How freely your agent works: ask before every change, ask before big changes, or full access.",
    where: "Settings, Permissions",
    link: "/settings/guard",
  },
  {
    name: "keys",
    does: "The keys and passwords OpenRho uses to reach the services you signed in to.",
    where: "Settings, Providers",
    link: "/settings/providers",
  },
  {
    name: "passwords",
    does: "The keys and passwords OpenRho uses to reach the services you signed in to.",
    where: "Settings, Providers",
    link: "/settings/providers",
  },
  {
    name: "sign_in",
    does: "Whether you are signed in to a service, and so whether your agent may use it in your name.",
    where: "Settings, Providers",
    link: "/settings/providers",
  },
  {
    name: "sharing",
    does: "Who a chat is shared with. Only the person shares a chat, never this tool.",
    where: "not in the window",
    can: "shared by the person, never by this tool",
    says: "Only the person shares a chat, never this tool.",
  },
]
