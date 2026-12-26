export const TALK_STATES = [
  "stopped",
  "connecting",
  "getting",
  "trouble",
  "interrupted",
  "speaking",
  "barging",
  "muted",
  "listening",
  "thinking",
  "hold",
] as const

export type TalkState = (typeof TALK_STATES)[number]

export type TalkFacts = {
  readonly failed: boolean
  readonly connecting: boolean
  /** The microphone's own phase. */
  readonly ears: "idle" | "starting" | "listening" | "finishing" | "downloading" | "downloaded" | "failed" | "none"
  /** They began to speak while it spoke, a moment ago. */
  readonly cut: boolean
  readonly speaking: boolean
  /** What it speaks is news from another chat, which nobody asked for just now. */
  readonly barging: boolean
  /** Sound of theirs is being heard. */
  readonly heard: boolean
  /** They said something and no answer has come. */
  readonly waiting: boolean
  readonly muted: boolean
  readonly hold: boolean
}

/** The one word a live talk shows, by what matters most to the person now. */
export function talkState(facts: TalkFacts): TalkState {
  if (facts.failed) return "stopped"

  if (facts.connecting) return "connecting"

  if (facts.ears === "downloading") return "getting"

  if (facts.ears === "failed" || facts.ears === "none") return "trouble"

  if (facts.cut) return "interrupted"

  if (facts.speaking) return facts.barging ? "barging" : "speaking"

  if (facts.heard && !facts.muted) return "listening"

  if (facts.waiting || facts.ears === "finishing") return "thinking"

  if (facts.muted) return "muted"

  return facts.hold ? "hold" : "listening"
}

/** What the card shows of a longer answer: its last sentence. */
export function lastSentence(text: string) {
  return (
    text
      .trim()
      .split(/(?<=[.!?])\s+/)
      .at(-1) ?? ""
  )
}
