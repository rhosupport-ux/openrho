import entries from "./catalog.json"

export const categories = ["All", "MCP servers", "Plugins", "Skills", "Agents"] as const
export type Category = (typeof categories)[number]
export type Listing = {
  id: string
  name: string
  author: string
  license: string
  category: Exclude<Category, "All">
  description: string
  source: string
  setup: string
  /** Exact package version, or absent for a vendor-hosted server. */
  version?: string
  package?: string
  /** The vendor's own hosted MCP endpoint; such a listing has no package to pin. */
  url?: string
}

export const catalog = entries as Listing[]

export function filterCatalog(query: string, category: Category) {
  const term = query.trim().toLowerCase()
  return catalog.filter((item) =>
    (category === "All" || item.category === category) &&
    [item.name, item.author, item.description, item.license, item.category].join(" ").toLowerCase().includes(term),
  )
}

export const serverName = (item: Listing) => "market-" + item.id

export function runtimeConfig(item: Listing) {
  if (item.category !== "MCP servers") return
  if (item.url) return { type: "remote" as const, url: item.url, disabled: true }
  if (!item.package) return
  return { type: "local" as const, command: ["npx", "-y", item.package + "@" + item.version], disabled: true }
}

export function configSnippet(item: Listing) {
  const config = runtimeConfig(item)
  if (!config) return
  return JSON.stringify({ mcp: { servers: { [serverName(item)]: config } } }, null, 2)
}

/**
 * The credential ID the runtime gives a hosted entry: "mcp_" + the first 16 hex digits of sha1(name NUL url)
 * (core/src/mcp/index.ts). Marketplace uses it to recognise the remote entry it added, which always carries one.
 */
export async function hostedIntegrationID(item: Listing) {
  if (!item.url) return
  const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(serverName(item) + "\u0000" + item.url))
  return "mcp_" + [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("").slice(0, 16)
}
