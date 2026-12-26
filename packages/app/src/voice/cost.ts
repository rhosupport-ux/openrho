import type { DictationEar } from "@/runtime/platform/dictation"
import type { VoiceOutput } from "@/runtime/platform/voice"
import type { ServerApi } from "@/runtime/server/api"

type Credit = Awaited<ReturnType<ServerApi["experimental"]["rhobear"]["credit"]>>

/** What the listening and speaking of a call draw on. The AI that answers is counted on its own. */
export type CallCost =
  | { type: "free"; seconds: number }
  | { type: "credit"; usd: number }
  | { type: "own" }
  | { type: "here" }
  | { type: "hearing" }

export function callCost(line: {
  /** One model that hears and speaks by itself, on the person's own key. */
  whole: boolean
  /** A maker of their own chosen in Settings, Voice. */
  ownEars: boolean
  ownMouth: boolean
  hears?: DictationEar
  speaks?: VoiceOutput
  credit?: Credit
}): CallCost | undefined {
  if (line.whole || (line.ownEars && line.ownMouth)) return { type: "own" }

  const hears = line.ownEars ? "own" : line.hears
  const speaks = line.ownMouth ? "own" : line.speaks

  if (hears === "rhobear" || speaks === "rhobear") {
    if (!line.credit) return
    const free = line.credit.voice?.seconds ?? 0

    return free > 0 ? { type: "free", seconds: free } : { type: "credit", usd: line.credit.balanceUsd }
  }

  if (!hears || !speaks) return

  const keyed = hears === "own" || speaks === "own" || speaks === "provider"

  if (keyed) return { type: "own" }

  // A voice switched off speaks nowhere: only the listening may be called free here.
  return speaks === "off" ? { type: "hearing" } : { type: "here" }
}
