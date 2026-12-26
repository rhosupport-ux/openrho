import type { ConfigEntry, McpServer, PluginInfo } from "@openrho/client/promise"
import { catalog, serverName } from "@/marketplace/catalog"
import { apps } from "@/marketplace/connect-apps"

type Document = Extract<ConfigEntry, { type: "document" }>

const documents = (entries: readonly ConfigEntry[]) =>
  entries.filter((entry): entry is Document => entry.type === "document")

/** What the person turned off in OpenRho; its entry stays where it stands. */
function off(entries: readonly ConfigEntry[], action: "mcp.use" | "plugin.use") {
  const own = documents(entries).find((entry) => entry.writable)

  const last = new Map(
    (own?.info.policies ?? []).flatMap((rule) =>
      rule.action === action && !/[*?]/.test(rule.resource) ? [[rule.resource, rule.effect] as const] : [],
    ),
  )

  return [...last].flatMap(([id, effect]) => (effect === "deny" ? [id] : []))
}

export type Config = NonNullable<NonNullable<Document["info"]["mcp"]>["servers"]>[string]

/** One connector of the person's own, wherever it was set up. */
export interface Own {
  readonly id: string
  readonly title: string
  /** The settings files it stands in; none when a plugin brings it. */
  readonly paths: readonly string[]
  readonly config?: Config
  readonly server?: McpServer
  readonly off: boolean
}

/** The name a person reads: the maker's where we know it, else what they called it themselves. */
export function connectorName(id: string, config?: Config, server?: Pick<McpServer, "title">) {
  const known = catalog.find((item) => serverName(item) === id)?.name ?? apps.find((app) => app.server === id)?.name

  if (known) return known

  if (server?.title) return server.title

  if (id.startsWith("pub_") && config?.type === "remote" && URL.canParse(config.url)) return new URL(config.url).host

  return spelled(id)
}

/** `family-calendar` and `list_events` as a person writes them. */
export const spelled = (id: string) => id.replace(/[-_]+/g, " ").replace(/^./u, (first) => first.toLocaleUpperCase())

/** Every connector, the ones that are off too, without those named in `not` (ours show elsewhere). */
export function yourConnectors(
  entries: readonly ConfigEntry[],
  servers: readonly McpServer[],
  not: readonly string[] = [],
): Own[] {
  const denied = off(entries, "mcp.use")
  const written = documents(entries).flatMap((entry) => Object.keys(entry.info.mcp?.servers ?? {}))
  const ids = [...new Set([...servers.map((server) => server.name), ...written])]

  return ids
    .filter((id) => !not.includes(id))
    .map((id) => {
      const files = documents(entries).filter((entry) => entry.info.mcp?.servers?.[id])
      const config = files.at(-1)?.info.mcp?.servers?.[id]
      const server = servers.find((item) => item.name === id)

      return {
        id,
        title: connectorName(id, config, server),
        paths: files.flatMap((entry) => (entry.path ? [entry.path] : [])),
        config,
        server,
        off: denied.includes(id) || !server || server.status.status === "disabled",
      }
    })
    .toSorted((a, b) => a.title.localeCompare(b.title))
}

/** A plugin the person added: a package's name or a file on this computer. */
export interface OwnPlugin {
  readonly target: string
  readonly title: string
  readonly paths: readonly string[]
  readonly info?: PluginInfo
  readonly off: boolean
}

const targetOf = (entry: unknown) =>
  typeof entry === "string"
    ? entry
    : entry && typeof entry === "object" && "package" in entry && typeof entry.package === "string"
      ? entry.package
      : undefined

/** `@scope/name@1.2.3` is called `@scope/name`; a file is called by its own name. */
export const pluginName = (target: string) =>
  /^(file:|[./~]|[A-Za-z]:)/.test(target)
    ? (target.split(/[\\/]/).filter(Boolean).at(-1) ?? target)
    : target.replace(/(?!^)@[^@/]*$/, "")

export function yourPlugins(entries: readonly ConfigEntry[], plugins: readonly PluginInfo[]): OwnPlugin[] {
  const denied = off(entries, "plugin.use")

  const listed = plugins.flatMap((info) => {
    if (info.source.type === "package") return [{ target: info.source.target, info }]

    return info.source.type === "local" ? [{ target: info.source.path, info }] : []
  })

  const written = documents(entries).flatMap((entry) =>
    (entry.info.plugins ?? []).flatMap((item) => {
      const target = targetOf(item)

      return target && !target.startsWith("-") && target !== "*" ? [target] : []
    }),
  )

  return [...new Set([...listed.map((item) => item.target), ...written])]
    .map((target) => ({
      target,
      title: pluginName(target),
      paths: documents(entries).flatMap((entry) =>
        entry.path && entry.info.plugins?.some((item) => targetOf(item) === target) ? [entry.path] : [],
      ),
      info: listed.find((item) => item.target === target)?.info,
      off: denied.includes(target),
    }))
    .toSorted((a, b) => a.title.localeCompare(b.title))
}

/** A line typed as in a terminal, in its words: quotes hold a word together. */
export function words(line: string) {
  return (line.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) ?? []).map((word) =>
    word.replace(/"([^"]*)"|'([^']*)'/g, "$1$2"),
  )
}

/** The name its tools carry: letters that stay the same in a rule. */
export const connectorID = (name: string) =>
  name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
