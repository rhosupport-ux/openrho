import { catalog, matches, serverName } from "@openrho/app/marketplace/catalog"
import { apps, stateOf } from "@openrho/app/marketplace/connect-apps"
import { connector, families, kindOf, pages, type Family } from "@openrho/app/marketplace/plugins-model"
import { fromPublic, type PublicEntry } from "@openrho/app/marketplace/public-list"

export type Pick =
  | { type: "mine"; server: string }
  | { type: "family"; id: Family["id"] }
  | { type: "app"; server: string }
  | { type: "listing"; id: string }
  | { type: "public"; id: string }
  | { type: "page"; url: string }

export type Seen = {
  /** MCP servers as saved in the settings, by name. */
  servers: Readonly<Record<string, { type?: string; url?: string } | undefined>>
  /** MCP servers as the engine has them now. */
  running: readonly { name: string; status: { status: string } }[]
  /** Our connector's parts that are added. */
  added: readonly Family[]
}

const words: Record<string, string> = {
  connected: "added ✓",
  needs_auth: "sign in",
  failed: "failed",
  disabled: "off",
  pending: "connecting",
}

/** The desktop's Marketplace > Connectors list, in its order, filtered the way it filters. */
export function marketRows(seen: Seen, query: string, found: readonly PublicEntry[]) {
  const fits = (...text: string[]) => matches(query, text)
  const has = (server: string) => !!seen.servers[server] || seen.running.some((item) => item.name === server)
  const taken = (app: (typeof apps)[number]) =>
    stateOf(app, seen.servers[app.server] as { type: string; url?: string } | undefined) === "taken"
  // What the person knows it as; the settings hold an id such as market-memory or pub_io_example_notes.
  const named = (server: string) =>
    catalog.find((item) => serverName(item) === server)?.name ??
    apps.find((item) => item.server === server)?.name ??
    (server.startsWith("pub_") ? URL.parse(seen.servers[server]?.url ?? "")?.host : undefined) ??
    server

  return [
    ...seen.running
      .filter((item) => item.name !== connector.server && fits(item.name, named(item.name)))
      .map((item) => ({
        value: { type: "mine", server: item.name } as Pick,
        title: named(item.name),
        description: undefined as string | undefined,
        category: "Yours",
        footer: words[item.status.status] ?? item.status.status,
      })),
    ...families
      .filter((item) => fits(item.name, item.line, "rhobear"))
      .map((item) => ({
        value: { type: "family", id: item.id } as Pick,
        title: item.name,
        description: item.line,
        category: "RHOBEAR",
        footer: seen.added.includes(item) ? "added ✓" : item.price,
      })),
    ...pages
      .filter((item) => fits(item.name, item.line, "rhobear"))
      .map((item) => ({
        value: { type: "page", url: item.url } as Pick,
        title: item.name,
        description: item.line,
        category: "RHOBEAR",
        footer: `${item.price}, opens its page`,
      })),
    ...apps
      .filter(
        (item) => (!has(item.server) || taken(item)) && fits(item.name, "apps gmail calendar drive github slack canva"),
      )
      .map((item) => ({
        value: { type: "app", server: item.server } as Pick,
        title: item.name,
        description: "Connect your apps through your own account",
        category: "Your apps",
        footer: taken(item) ? "name in use" : "add",
      })),
    ...catalog
      .filter(
        (item) => item.category === "MCP servers" && !has(serverName(item)) && fits(item.name, item.line, item.author),
      )
      .map((item) => ({
        value: { type: "listing", id: item.id } as Pick,
        title: item.name,
        description: item.line,
        category: "Connectors",
        footer: kindOf(item) === "steps" ? "a few steps" : "add",
      })),
    ...found
      .filter((item) => !has(fromPublic(item).server))
      .map((item) => ({
        value: { type: "public", id: item.id } as Pick,
        title: item.title,
        description: item.description,
        category: "Public list, made by others",
        footer: item.publisher,
      })),
  ]
}
