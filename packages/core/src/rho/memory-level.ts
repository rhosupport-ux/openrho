export * as MemoryLevel from "./memory-level.js"

/** How short of memory this computer is, what may go then and in which order, and whether anything new may start. */
import { MachineMemory } from "@openrho/schema/machine-memory"
import { Clock, Effect } from "effect"

const MINUTE = 60_000
/** A tool server that was just used is about to be used again. */
const SERVER_UNUSED = MINUTE
const FOLDER_UNUSED = 5 * MINUTE
/** An older reading says nothing about now. */
const FRESH = 2 * MINUTE
/** What starts by itself waits this long at most for room, in milliseconds; then it runs all the same. */
export const WAITS = 15 * MINUTE

export type Memory = { readonly total: number; readonly available: number }
export type Level = "enough" | "short" | "full"

export const level = (memory: Memory): Level => {
  if (memory.available < MachineMemory.fullUnder(memory.total)) return "full"
  return memory.available < MachineMemory.shortUnder(memory.total) ? "short" : "enough"
}

export type Candidate = {
  readonly kind: "server" | "folder"
  /** How long nobody has used it, in milliseconds. */
  readonly unused: number
  /** Work runs in it, a terminal or a page is open in it, or its settings say it stays. */
  readonly needed: boolean
  /** Let go once already and opened again: somebody looks at it, and it would only go round in circles. */
  readonly back?: boolean
}

/** What may go, in the order it goes: resting servers before folders, the longest unused first. */
export function choose<Item extends Candidate>(memory: Memory, candidates: readonly Item[]): readonly Item[] {
  if (level(memory) === "enough") return []
  const least = { server: SERVER_UNUSED, folder: FOLDER_UNUSED }
  const order = { server: 0, folder: 1 }
  return candidates
    .filter((item) => !item.needed && !item.back && item.unused >= least[item.kind])
    .toSorted((left, right) => order[left.kind] - order[right.kind] || right.unused - left.unused)
}

// Written by the engine's own watch (memory-short.ts), so an embedded core, and a test, without one never holds anything back.
let reading: (Memory & { readonly at: number }) | undefined

/** What is left while it is too little for anything new to start by itself, or undefined while there is room. */
export const full = Effect.map(Clock.currentTimeMillis, (now) =>
  reading && now - reading.at < FRESH && level(reading) === "full" ? reading : undefined,
)

/** For a script's helpers: a script cannot do their part itself, as a model that is told so can. */
export const room = Effect.gen(function* () {
  while (yield* full) yield* Effect.sleep("5 seconds")
}).pipe(Effect.timeoutOption(WAITS), Effect.asVoid)

export const note = (next: typeof reading) => {
  reading = next
}
