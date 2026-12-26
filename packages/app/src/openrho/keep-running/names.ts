import { createSignal } from "solid-js"

const KEPT = "openrho.keep.names"
const read = (): Readonly<Record<string, string>> => {
  try {
    const found: unknown = JSON.parse(localStorage.getItem(KEPT) ?? "{}")

    return Object.fromEntries(Object.entries(found ?? {}).filter(([, name]) => typeof name === "string"))
  } catch {
    return {}
  }
}
const [names, setSignal] = createSignal(read())

/** What the account calls its rented servers, by this window's key of each computer. Kept, so they stand at once. */
export function setRentedNames(all: Readonly<Record<string, string>>) {
  setSignal(all)
  try {
    localStorage.setItem(KEPT, JSON.stringify(all))
  } catch {
    // Read anew the next time.
  }
}

/** The name a person knows a rented server by; `fallback` for one whose name is not known yet. Others keep theirs. */
export function rentedName(key: string, name: string, fallback: string) {
  return names()[key] ?? (/^rhobear-own-space-[0-9a-f]+$/.test(name) ? fallback : name)
}
