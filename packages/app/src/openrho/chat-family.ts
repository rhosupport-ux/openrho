import type { JsonValue } from "@openrho/client/promise"
import { Option, Schema } from "effect"

/** What the engine keeps about chats that write to chats (`core/src/session/letter.ts`). */
const FROM = "openrho/from"

export const STARTED_BY = "openrho/startedBy"

/** On the side chat of a live talk (`core/src/session/beside.ts`): the chat it stands beside. */
export const BESIDE = "openrho/beside"

export type OtherChat = { readonly sessionID: string; readonly title: string }

type Metadata = { readonly [key: string]: JsonValue } | null | undefined

const Other = Schema.Struct({ sessionID: Schema.String, title: Schema.String })

const decodeOther = Schema.decodeUnknownOption(Other)

const other = (value: JsonValue | undefined): OtherChat | undefined => Option.getOrUndefined(decodeOther(value))

/** The chat a message came from, when no person wrote it. */
export const messageFrom = (metadata: Metadata) => other(metadata?.[FROM])

/** The chat that opened this one. */
export const startedBy = (metadata: Metadata) => other(metadata?.[STARTED_BY])

/** Whether it is the side chat of a live talk. What it answers is heard, so nothing else tells about it. */
export const isSideChat = (metadata: Metadata) => other(metadata?.[BESIDE]) !== undefined

/** A chat another one opened stands right below it, one step in. The others keep their order. */
export function families<Entry>(
  list: readonly Entry[],
  of: (entry: Entry) => { readonly id: string; readonly by?: string },
): readonly { readonly entry: Entry; readonly inside: boolean }[] {
  const ids = new Map(list.map((entry) => [of(entry).id, of(entry).by]))

  /** The chat at the top, however many opened one another in between. */
  const top = (id: string) => {
    const seen = new Set<string>()
    let at = id

    for (let by = ids.get(at); by !== undefined && ids.has(by); by = ids.get(at)) {
      if (seen.has(by)) return id
      seen.add(by)
      at = by
    }

    return at
  }

  const opened = Map.groupBy(list, (entry) => top(of(entry).id))

  return list.flatMap((entry) => {
    const { id } = of(entry)

    if (top(id) !== id) return []

    return (opened.get(id) ?? [])
      .toSorted((a, b) => Number(of(b).id === id) - Number(of(a).id === id))
      .map((item) => ({ entry: item, inside: of(item).id !== id }))
  })
}

/** The chats that were opened by one of these, however many stand between them, without these themselves. */
export function below<Entry>(
  list: readonly Entry[],
  chosen: readonly Entry[],
  of: (entry: Entry) => { readonly id: string; readonly by?: string },
): readonly Entry[] {
  const own = new Set(chosen.map((entry) => of(entry).id))
  const found = new Set(own)

  for (let before = 0; before !== found.size; ) {
    before = found.size
    list.forEach((entry) => {
      const { id, by } = of(entry)

      if (by !== undefined && found.has(by)) found.add(id)
    })
  }

  return list.filter((entry) => found.has(of(entry).id) && !own.has(of(entry).id))
}

/**
 * The chats grouped by the computer their family runs on: a heading per computer in the computers' own order, and a
 * chat another one opened stays under its parent's computer. A computer no longer listed keeps its heading last.
 */
export function byComputer<Row>(
  rows: readonly Row[],
  of: (row: Row) => { readonly key: string; readonly inside: boolean; readonly computer: string },
  computers: readonly { readonly key: string; readonly name: string }[],
): readonly { readonly key: string; readonly name: string; readonly keys: readonly string[] }[] {
  const groups = new Map<string, string[]>()
  let computer = ""

  for (const row of rows) {
    const placed = of(row)

    if (!placed.inside) computer = placed.computer
    const keys = groups.get(computer) ?? []

    keys.push(placed.key)
    groups.set(computer, keys)
  }

  const listed = new Set(computers.map((item) => item.key))

  const order = [
    ...computers.filter((item) => groups.has(item.key)),
    ...[...groups.keys()].flatMap((key) => (listed.has(key) ? [] : [{ key, name: key }])),
  ]

  return order.map((item) => ({ key: item.key, name: item.name, keys: groups.get(item.key) ?? [] }))
}
