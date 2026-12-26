import { MachineMemory } from "@openrho/schema/machine-memory"

/**
 * When this computer is running out of memory, as the card that says so needs it: low only after it stayed low for a
 * while, over only after it stayed clearly better for longer, and quiet again for one low time once the card was closed.
 *
 * Every function here is pure; the card feeds it readings and times them.
 */

const GIGABYTE = 1024 * 1024 * 1024

/** Low under a tenth of the memory, or under 1.5 GB, whichever is larger… */
export const LOW_SHARE = 0.1

export const LOW_BYTES = 1.5 * GIGABYTE

/** …but never more than a quarter of it, so a small computer is not called low all day. */
export const MOST_SHARE = 0.25

/** Low for this long before anyone is told. */
export const LOW_FOR_MS = 30_000

/** Over again once it is this much of the memory better than the line, and stayed there. */
export const BETTER_SHARE = 0.05

export const OVER_FOR_MS = 60_000

/** The soonest the card looks again, however often it is asked. */
export const EVERY_MS = 10_000

/** The line under which this computer counts as low, in bytes. */
export function line(total: number) {
  return Math.min(total * MOST_SHARE, Math.max(total * LOW_SHARE, LOW_BYTES))
}

export function isLow(total: number, available: number) {
  return available < line(total)
}

/** Clearly better than the line, not merely over it: five points of the memory above it. */
export function isOver(total: number, available: number) {
  return available >= line(total) + total * BETTER_SHARE
}

/** One look at the computer. `at` is when it was read, and `working` how many chats ran then. */
export type Reading = {
  readonly at: number
  readonly total: number
  readonly available: number
  readonly working: number
}

/**
 * Quiet: nothing to say. Low: the card stands while a chat works, until it is closed. The runs in between are kept so a
 * reading that only touches the line neither flickers the card in nor out.
 */
export type MemoryLowState = {
  readonly status: "quiet" | "low"
  /** When the run of low readings began, while one runs. */
  readonly lowSince?: number
  /** When the run of clearly better readings began, while one runs. */
  readonly overSince?: number
  /** The card was closed for this low time, and stays away until memory is back and low again. */
  readonly closed?: boolean
}

export type MemoryLowEvent = { readonly type: "read"; readonly reading: Reading } | { readonly type: "closed" }

export const initial: MemoryLowState = { status: "quiet" }

export function transition(state: MemoryLowState, event: MemoryLowEvent): MemoryLowState {
  if (event.type === "closed") return state.status === "low" && !state.closed ? { ...state, closed: true } : state

  const { at, total, available } = event.reading

  if (state.status === "quiet") {
    if (!isLow(total, available)) return state.lowSince === undefined ? state : initial
    const lowSince = state.lowSince ?? at

    return at - lowSince >= LOW_FOR_MS ? { status: "low", lowSince } : { status: "quiet", lowSince }
  }

  // Still low, or only a little better: the run of clearly better readings starts over, and the card stays as it was.
  if (!isOver(total, available)) return state.overSince === undefined ? state : { ...state, overSince: undefined }

  const overSince = state.overSince ?? at

  if (at - overSince >= OVER_FOR_MS) return initial

  return state.overSince === undefined ? { ...state, overSince } : state
}

/** Whether the card stands: memory is low, it was not closed for this time, and at least one chat is working. */
export function notice(state: MemoryLowState, working: number) {
  return state.status === "low" && !state.closed && working > 0
}

/** Whether to look at the computer now: never while the window is hidden and nothing runs. */
export function reads(input: { readonly hidden: boolean; readonly working: number }) {
  return !input.hidden || input.working > 0
}

/** When to look again: never sooner than `EVERY_MS` after the last look. */
export function nextReadAt(lastReadAt: number) {
  return lastReadAt + EVERY_MS
}

/** Longer ago than this, what the engine let go of is no news. */
export const NEWS_FOR_MS = 60_000

/** Whether to say what the engine let go of: once for each time, and only while it is news. */
export function news(letGo: { readonly at: number } | undefined, said: number, now: number) {
  return letGo !== undefined && letGo.at > said && now - letGo.at < NEWS_FOR_MS
}

/** The chats that hold the most, two at most; none on a computer that does not tell what belongs to whom. */
export function holders<Chat extends { readonly bytes: number; readonly title?: string }>(chats: readonly Chat[]) {
  return chats
    .flatMap((chat) => (chat.title && chat.bytes > 0 ? [{ title: chat.title, bytes: chat.bytes }] : []))
    .toSorted((left, right) => right.bytes - left.bytes)
    .slice(0, 2)
}

/** Whether the engine starts no timer and no helper by itself now, by the same line it goes by. */
export function holdsBack(total: number, available: number) {
  return available < MachineMemory.fullUnder(total)
}
