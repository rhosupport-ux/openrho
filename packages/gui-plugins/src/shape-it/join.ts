/** Data too large to compare by value, such as a mesh. Equal keys mean equal data. */
export type Stuff = { readonly key: string; readonly data: unknown }

/** One part of a model, field by field, as the person and the agent may each change it. */
export type Part = {
  readonly id: string
  readonly name: string
  /** Where it stands: a 4 by 4 matrix, column by column, in millimetres. */
  readonly place: readonly number[]
  readonly color: string
  readonly cut: Stuff | null
  readonly paint: Stuff | null
  readonly mesh: Stuff
}

export type Fields = Partial<Omit<Part, "id">>

/** One thing to do to the parts on the screen. */
export type Change =
  | { readonly type: "add"; readonly part: Part }
  | { readonly type: "set"; readonly id: string; readonly fields: Fields }
  | { readonly type: "remove"; readonly id: string }

const fields = ["name", "place", "color", "cut", "paint", "mesh"] as const

/** A file keeps places as short decimals, so a place that went through one differs in the last digits. */
const near = 1e-3

function same(a: Part, b: Part, field: (typeof fields)[number]) {
  if (field === "place") {
    return a.place.length === b.place.length && a.place.every((value, index) => Math.abs(value - b.place[index]) < near)
  }

  if (field === "name" || field === "color") return a[field] === b[field]

  return a[field]?.key === b[field]?.key
}

function different(part: Part, from: Part) {
  return fields.filter((field) => !same(part, from, field))
}

const byId = (parts: readonly Part[]) => new Map(parts.map((part) => [part.id, part]))

/** How many things differ between two states of a model. */
export function distance(a: readonly Part[], b: readonly Part[]) {
  const others = byId(b)
  const shared = a.filter((part) => others.has(part.id))

  return (
    a.length +
    b.length -
    shared.length * 2 +
    shared.reduce((sum, part) => sum + different(part, others.get(part.id)!).length, 0)
  )
}

/**
 * Gives the parts of a file their ids back. A program that rewrites a 3MF may drop them; a part without a known id is
 * the one part of the same name that is missing, or else a new one.
 */
export function recognize(parts: readonly Part[], base: readonly Part[]): Part[] {
  const known = byId(base)
  const there = new Set(parts.map((part) => part.id))
  const missing = base.filter((part) => !there.has(part.id))

  return parts.map((part) => {
    if (known.has(part.id)) return part
    const index = missing.findIndex((old) => old.name === part.name)

    if (index < 0) return part

    return { ...part, id: missing.splice(index, 1)[0].id }
  })
}

/**
 * What the agent's file changes on the screen, field by field. Both started from `base`. Where both changed the same
 * field of a part, the person's stays; a part the person took away stays away, and a part the agent took away stays
 * while the person has changed it.
 */
export function join(input: {
  readonly base: readonly Part[]
  readonly mine: readonly Part[]
  readonly theirs: readonly Part[]
}): Change[] {
  const base = byId(input.base)
  const mine = byId(input.mine)
  const theirs = byId(input.theirs)

  const changed = input.theirs.flatMap((part): Change[] => {
    const old = base.get(part.id)
    const own = mine.get(part.id)

    if (!own) return old ? [] : [{ type: "add", part }]
    const take = different(part, old ?? own).filter((field) => !old || same(own, old, field))

    if (!old || !take.length) return []

    return [{ type: "set", id: part.id, fields: Object.fromEntries(take.map((field) => [field, part[field]])) }]
  })

  const removed = input.mine.flatMap((part): Change[] => {
    const old = base.get(part.id)

    return old && !theirs.has(part.id) && !different(part, old).length ? [{ type: "remove", id: part.id }] : []
  })

  return [...changed, ...removed]
}

/** The parts after some changes, without a screen. */
export function applied(parts: readonly Part[], changes: readonly Change[]): Part[] {
  const now = byId(parts)

  changes.forEach((change) => {
    if (change.type === "add") return now.set(change.part.id, change.part)

    if (change.type === "remove") return now.delete(change.id)
    const part = now.get(change.id)

    return part && now.set(change.id, { ...part, ...change.fields })
  })

  return [...now.values()]
}
