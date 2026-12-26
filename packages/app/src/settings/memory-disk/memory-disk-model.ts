import type { MemoryDisk } from "@openrho/schema/memory-disk"

/** The numbers the Memory and disk page shows, worked out without a window, so they can be checked on their own. */

export type MemoryRow =
  | { readonly id: "app"; readonly kind: "app"; readonly bytes: number }
  | {
      readonly id: string
      readonly kind: "chat"
      readonly sessionID: string
      readonly title: string | undefined
      readonly tools: number
      readonly terminals: number
      /** What its terminals hold, when that could be measured. */
      readonly bytes: number | undefined
    }
  | { readonly id: string; readonly kind: "model"; readonly name: string; readonly bytes: number }

/** A thousand is a thousand here: a person reads these, and a drive's own numbers are already rounded. */
export function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B"
  const units = ["B", "KB", "MB", "GB", "TB"]
  const step = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1000)))
  const value = bytes / 1000 ** step
  const digits = step === 0 ? 0 : value < 10 ? 1 : 0

  // Rounding 999,999 to "1000 KB" reads as a unit that is not used; step up instead.
  if (Number(value.toFixed(digits)) < 1000 || step === units.length - 1) return `${value.toFixed(digits)} ${units[step]}`
  const next = value / 1000

  return `${next.toFixed(next < 10 ? 1 : 0)} ${units[step + 1]}`
}

/** How much of a space is in use, from 0 to 100; nothing when the space was never read. */
export function percent(used: number, total: number) {
  if (!Number.isFinite(total) || total <= 0) return 0

  return Math.min(100, Math.max(0, Math.round((used / total) * 100)))
}

/** Biggest first. What cannot be measured stands at the end, in the order it came, never guessed at. */
export function order(rows: readonly MemoryRow[]) {
  return [...rows].sort((a, b) => {
    const left = a.bytes
    const right = b.bytes
    if (left === undefined && right === undefined) return 0
    if (left === undefined) return 1
    if (right === undefined) return -1
    return right - left
  })
}

export type Worth = { readonly id: string; readonly what: "caches" | "model" | "copies"; readonly bytes: number; readonly name?: string }

/**
 * What is safe to clear, and nothing else: the caches, the models no chat used for a month, and the old folder
 * copies. Chats, the database, settings and keys are never in this list, because they are never passed in.
 */
export function worth(input: {
  readonly caches: number
  readonly stale: readonly MemoryDisk.Model[]
  readonly copies: { readonly bytes: number; readonly enabled: boolean }
}) {
  return [
    ...(input.caches > 0 ? [{ id: "caches", what: "caches" as const, bytes: input.caches }] : []),
    ...input.stale.flatMap((model) =>
      model.bytes > 0 ? [{ id: model.id, what: "model" as const, bytes: model.bytes, name: model.name }] : [],
    ),
    // With the switch off the button would do nothing, so the copies are not offered.
    ...(input.copies.enabled && input.copies.bytes > 0
      ? [{ id: "copies", what: "copies" as const, bytes: input.copies.bytes }]
      : []),
  ].sort((a, b) => b.bytes - a.bytes) satisfies Worth[]
}

/** "12 copies went, 8.4 GB in all." What a day's look did, in one line. */
export function wentLine(report: MemoryDisk.CopyReport | undefined) {
  if (!report) return { count: 0, bytes: 0 }

  return {
    count: report.went.length,
    bytes: report.went.reduce((all, copy) => all + copy.bytes, 0),
  }
}

/** The places, in the order the page shows them, with what is known of each so far. */
export const PLACES: readonly MemoryDisk.PlaceID[] = ["copies", "models", "downloads", "logs"]
