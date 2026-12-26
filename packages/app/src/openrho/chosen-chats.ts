/** The keys chosen in the list of chats, after a click with or without Shift. `from` is where the last click was. */
export type Chosen = { readonly keys: ReadonlySet<string>; readonly from?: string }

export const NONE: Chosen = { keys: new Set() }

/** One more, or one less. With Shift: everything from the last click to this one. */
export function choose(chosen: Chosen, list: readonly string[], key: string, range = false): Chosen {
  const from = chosen.from === undefined ? -1 : list.indexOf(chosen.from)
  const to = list.indexOf(key)

  if (range && from >= 0 && to >= 0)
    return { keys: new Set([...chosen.keys, ...list.slice(Math.min(from, to), Math.max(from, to) + 1)]), from: key }
  const keys = new Set(chosen.keys)

  if (!keys.delete(key)) keys.add(key)

  return { keys, from: key }
}
