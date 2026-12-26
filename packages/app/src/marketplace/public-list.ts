import type { Server } from "./connect-apps"

/** RHOBEAR's daily copy of the official MCP Registry: servers that need no key to add. Strangers', not ours. */
const LIST_URL = "https://api.rhobear.ai/v1/catalog/plugins"

export const PAGE = 24

const PREFIX = "pub_"

export type PublicEntry = { id: string; title: string; description: string; url: string; publisher: string }

/** `next` is where the following page starts: the server drops addresses it will not hand out. */
export type Found = { next?: number; total?: number; categories: { id: string; label: string }[]; items: PublicEntry[] }

export function publicUrl(query: string, category: string | undefined, offset: number) {
  const params = new URLSearchParams({ limit: String(PAGE), offset: String(offset) })

  if (query.trim()) params.set("q", query.trim())

  if (category) params.set("category", category)

  return `${LIST_URL}?${params}`
}

const text = (value: unknown, max: number) => (typeof value === "string" ? value.slice(0, max) : "")

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === "object" ? (value as Record<string, unknown>) : {}

export function parseFound(body: unknown): Found | undefined {
  const answer = record(body)

  if (!Array.isArray(answer.items) || !Array.isArray(answer.categories)) return

  return {
    next: typeof answer.next === "number" ? answer.next : undefined,
    total: typeof answer.total === "number" ? answer.total : undefined,
    categories: answer.categories.map(record).map((item) => ({ id: text(item.id, 40), label: text(item.label, 60) })),
    items: answer.items.map(record).flatMap((item) => {
      const entry = {
        id: text(item.id, 200),
        title: text(item.title, 120),
        description: text(item.description, 500),
        url: text(item.url, 512),
        publisher: text(item.publisher, 120),
      }

      return entry.id && entry.title && entry.url.startsWith("https://") && URL.canParse(entry.url) ? [entry] : []
    }),
  }
}

/** A server name no other entry or built-in can share, of letters that stay the same in a permission rule. */
export function publicName(id: string) {
  const hash = [...id].reduce((sum, char) => Math.imul(sum ^ char.charCodeAt(0), 16777619) >>> 0, 2166136261)

  const slug = id
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .slice(0, 32)

  return `${PREFIX}${slug}_${hash.toString(36)}`
}

export const fromPublic = (entry: PublicEntry): Server => ({
  name: entry.title,
  server: publicName(entry.id),
  url: entry.url,
})

/**
 * The ones already added, read back from settings, whatever page or search is showing. Only what this page saves: its
 * kind of name together with its ask rule, so a server a person set up by hand is not listed here.
 */
export function addedPublic(
  servers: Readonly<Record<string, { url?: string }>>,
  rules: readonly { action: string; effect: string }[],
): Server[] {
  return Object.entries(servers).flatMap(([server, config]) =>
    /^pub_[a-z0-9_]*_[a-z0-9]+$/.test(server) &&
    rules.some((rule) => rule.action === `${server}_*` && rule.effect === "ask") &&
    config.url &&
    URL.canParse(config.url)
      ? [{ name: new URL(config.url).host, server, url: config.url }]
      : [],
  )
}

export const addPublicSheet = (entry: PublicEntry) => ({
  title: `Add ${entry.title}?`,
  text: `Made by ${entry.publisher}, not by RHOBEAR. It can see what your agent sends it. OpenRho asks before it uses any of its tools.`,
  confirm: `Add ${entry.title}`,
})

export async function findPublic(query: string, category: string | undefined, offset: number) {
  const response = await fetch(publicUrl(query, category, offset), { signal: AbortSignal.timeout(10_000) })

  return response.ok ? parseFound(await response.json()) : undefined
}
