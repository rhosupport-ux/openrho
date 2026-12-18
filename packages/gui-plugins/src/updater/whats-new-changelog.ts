import { Effect, Option, Predicate, Schema } from "effect"

// OpenRho's own release notes, published beside its installers (a hard fork: never OpenCode's changelog).
const CHANGELOG_URL = "https://models.rhobear.ai/releases/openrho-desktop/changelog.json"

export type Highlight = {
  title: string
  description: string
  media?: { type: "image" | "video"; src: string; alt?: string }
}

/** An optional field that reads as absent when it holds anything else, as the changelog is read leniently. */
function lenient<S extends Schema.ConstraintCodec<unknown, unknown>>(schema: S) {
  const field = Schema.optional(schema)

  return Schema.catchDecoding<typeof field>(() => Effect.succeed(Option.none()))(field)
}

/** A list entry that reads as undefined when it is malformed, so the rest of the list still counts. */
function entry<S extends Schema.ConstraintCodec<unknown, unknown>>(schema: S) {
  const item = Schema.UndefinedOr(schema)

  return Schema.catchDecoding<typeof item>(() => Effect.succeed(Option.some(undefined)))(item)
}

const Text = lenient(Schema.Union([Schema.String, Schema.Number]))

const Media = Schema.Struct({ type: Text, src: Text, url: Text })

const Item = Schema.Struct({ title: Text, description: Text, shortDescription: Text, media: lenient(Media) })

const Group = Schema.Struct({ ...Item.fields, source: Text, items: lenient(Schema.Array(entry(Item))) })

const Release = Schema.Struct({
  tag: Text,
  tag_name: Text,
  name: Text,
  highlights: lenient(Schema.Array(entry(Group))),
})

const Releases = Schema.Array(entry(Release))

const Changelog = Schema.Union([Releases, Schema.Struct({ releases: Releases })])

const decodeChangelog = Schema.decodeUnknownOption(Changelog)

/**
 * The desktop highlights of the releases since `previous`, from the changelog; none when it holds none. Rejects when the
 * request fails, so the release stays unseen for the next start.
 */
export async function loadWhatsNewHighlights(input: {
  readonly previous: string
  readonly current: string
  readonly signal: AbortSignal
}): Promise<readonly Highlight[]> {
  const response = await fetch(CHANGELOG_URL, { signal: input.signal, headers: { Accept: "application/json" } })

  if (!response.ok) throw new Error(`The changelog request failed with ${response.status}`)

  return Option.match(decodeChangelog(await response.json()), {
    onNone: () => [],
    onSome: (changelog) => sliceHighlights(releases(changelog), input.current, input.previous),
  })
}

function releases(changelog: typeof Changelog.Type) {
  return ("releases" in changelog ? changelog.releases : changelog).flatMap((release) => {
    if (!release) return []

    const groups = release.highlights ?? []

    return [
      {
        tag: text(release.tag) ?? text(release.tag_name) ?? text(release.name),
        highlights: groups.flatMap((group) => {
          const source = text(group?.source)

          if (!group || !source?.toLowerCase().includes("desktop")) return []

          if (group.items) return group.items.flatMap((item) => (item ? Option.toArray(highlight(item)) : []))

          return Option.toArray(highlight(group))
        }),
      },
    ]
  })
}

function highlight(item: typeof Item.Type): Option.Option<Highlight> {
  const title = text(item.title)
  const description = text(item.description) ?? text(item.shortDescription)

  if (!title || !description) return Option.none()

  return Option.some({ title, description, media: media(item.media, title) })
}

function media(value: typeof Media.Type | undefined, alt: string): Highlight["media"] {
  const type = text(value?.type)?.toLowerCase()
  const src = text(value?.src) ?? text(value?.url)

  if (!src) return

  if (type !== "image" && type !== "video") return

  return { type, src, alt }
}

/** A trimmed, non-empty string, or a number written out. */
function text(value: string | number | undefined) {
  if (Predicate.isNumber(value)) return String(value)

  return value?.trim() || undefined
}

function normalizeVersion(value: string | undefined) {
  const text = value?.trim()

  if (!text) return

  return text.startsWith("v") || text.startsWith("V") ? text.slice(1) : text
}

function sliceHighlights(list: { tag?: string; highlights: Highlight[] }[], current: string, previous: string) {
  const now = normalizeVersion(current)
  const before = normalizeVersion(previous)

  const start = (() => {
    if (!now) return 0

    const index = list.findIndex((release) => normalizeVersion(release.tag) === now)

    return index === -1 ? 0 : index
  })()

  const end = (() => {
    if (!before) return list.length

    const index = list.findIndex((release, i) => i >= start && normalizeVersion(release.tag) === before)

    return index === -1 ? list.length : index
  })()

  const seen = new Set<string>()

  return list
    .slice(start, end)
    .flatMap((release) => release.highlights)
    .filter((item) => {
      const key = [item.title, item.description, item.media?.type ?? "", item.media?.src ?? ""].join("\n")

      if (seen.has(key)) return false

      seen.add(key)

      return true
    })
    .slice(0, 5)
}
