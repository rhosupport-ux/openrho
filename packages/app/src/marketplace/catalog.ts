import entries from "./catalog.json"

export type Category = "MCP servers" | "Plugins" | "Skills" | "Agents"

export type Listing = {
  id: string
  name: string
  author: string
  license: string
  category: Category
  description: string
  /** What it does, in a person's words. */
  line: string
  /** The registry catalogue's category names, so the big public list can share the chips. */
  topic: string
  source: string
  setup: string
  /** Exact package version, or absent for a vendor-hosted server. */
  version?: string
  package?: string
  /** The vendor's own hosted MCP endpoint; such a listing has no package to pin. */
  url?: string
  /** Works without an account at the vendor's. */
  open?: boolean
  /** The vendor refuses our app today (Figma answers its registration with 403): shown as not yet, never offered. */
  closed?: boolean
}

// SAFETY: catalog.json ships with the app; catalog.test.ts checks every entry has the fields Listing names.
export const catalog = entries as Listing[]

export const topics = [...new Set(catalog.map((item) => item.topic))].sort()

/** `topic` is one of `topics`, or absent for every listing. */
export function filterCatalog(query: string, topic?: string) {
  return catalog.filter(
    (item) => (!topic || item.topic === topic) && matches(query, [item.name, item.author, item.line, item.description]),
  )
}

export function matches(query: string, words: string[]) {
  return words.join(" ").toLowerCase().includes(query.trim().toLowerCase())
}

export const serverName = (item: Listing) => "market-" + item.id

export function runtimeConfig(item: Listing) {
  if (item.category !== "MCP servers") return

  if (item.url) return { type: "remote" as const, url: item.url, disabled: true }

  if (!item.package) return

  return { type: "local" as const, command: ["npx", "-y", item.package + "@" + item.version], disabled: true }
}
