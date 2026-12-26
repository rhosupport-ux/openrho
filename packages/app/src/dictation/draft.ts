import type { DictationEvent } from "@/runtime/platform/dictation"

/** The question box, as dictation writes in it. Offsets count the draft's inline text. */
export type DictationBox = {
  text(): string
  cursor(): number
  /** How many files, pictures and comments go along with the text. */
  attached(): number
  replace(start: number, end: number, content: string): void
}

/**
 * Writes one dictation into the box at the caret and keeps rewriting its own words as they improve. Words the person
 * edits meanwhile are theirs: from then on only sentences spoken later are added, at the caret.
 */
export function createDictationDraft(box: DictationBox) {
  let start = box.cursor()
  let written = ""
  // The whole draft as dictation left it, to see what the person changed since.
  let seen = box.text()
  // How much of the settled text belongs to earlier, edited words.
  let kept = 0
  // The person changed the sentence being spoken: nothing is written until it has settled.
  let waiting = false

  /** Returns false when the draft was sent or cleared, so there is nothing left to write into. */
  const write = (settled: string, live: string) => {
    const text = box.text()
    const at = follow(seen, text, start, start + written.length)
    seen = text

    if (written && at === undefined) {
      if (!text.trim()) return false
      kept = settled.length
      waiting = !!live
      written = ""

      return true
    }

    if (waiting) {
      if (!text.trim()) return false

      if (settled.length <= kept) return true
      kept = settled.length
      waiting = false
    }

    start = written && at !== undefined ? at : box.cursor()
    const words = [settled.slice(kept).trim(), live].filter(Boolean).join(" ")
    const before = text[start - 1]
    const after = text[start + written.length]

    const next = words
      ? `${before && !/\s/.test(before) ? " " : ""}${words}${after && !/[\s.,!?;:)]/.test(after) ? " " : ""}`
      : ""

    if (next !== written) box.replace(start, start + written.length, next)
    written = next
    seen = box.text()

    return true
  }

  return (event: Exclude<DictationEvent, { type: "error" | "speech" }>) =>
    event.type === "done" ? write(event.text, "") : write(event.settled, event.live)
}

/**
 * Where a range of the draft is after an edit; undefined when the edit touched it. The same letters can often be edited
 * in more than one way ("one" to "one one"): when those ways disagree about the range, it counts as touched.
 */
function follow(before: string, after: string, start: number, end: number) {
  const shortest = Math.min(before.length, after.length)

  const same = (at: (index: number) => boolean) => {
    let count = 0

    while (count < shortest && at(count)) count++

    return count
  }

  const front = same((index) => before[index] === after[index])
  const back = same((index) => before[before.length - 1 - index] === after[after.length - 1 - index])

  const place = (kept: number, tail: number) => {
    if (before.length - tail <= start) return start + after.length - before.length

    return kept >= end ? start : undefined
  }

  const early = place(Math.min(front, shortest - back), back)

  return early === place(front, Math.min(back, shortest - front)) ? early : undefined
}
