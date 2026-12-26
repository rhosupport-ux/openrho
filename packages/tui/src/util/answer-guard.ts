import type { KeyEvent } from "@opentui/core"

/** A card takes nothing for this long after it opens, nor this long after typing: those keys were meant for a text. */
export const ANSWER_QUIET_MS = 500
/** A key held down repeats faster than anybody presses it twice; some keyboards take 100 ms for it. */
const HELD_MS = 150

type Key = Pick<KeyEvent, "name" | "sequence" | "ctrl" | "meta" | "option" | "super" | "hyper" | "repeated">

/** What a key types, or undefined for a key that types nothing. */
export function typedText(key: Key) {
  if (key.ctrl || key.meta || key.option || key.super || key.hyper) return undefined
  return key.sequence && !/^\p{Cc}/u.test(key.sequence) ? key.sequence : undefined
}

/**
 * The keys that go to an answer and give it. An arrow goes to No and stays there, only Tab walks on from it, only Enter
 * answers. Any other key lets go of what was chosen.
 */
export const ANSWER_KEYS: ReadonlySet<string> = new Set(["left", "right", "up", "down", "tab", "return"])

/**
 * Where Tab goes from here: No, which stands first, then a stop with nothing chosen, then the yes answers, the widest
 * last. It does not wrap around.
 */
export function walkAnswers<T>(answers: readonly T[], chosen: T | undefined, step: number) {
  const stops = [answers[0], undefined, ...answers.slice(1)]
  return stops[Math.max(0, Math.min(stops.length - 1, stops.indexOf(chosen) + step))]
}

/**
 * Tells an answer from a key that was meant for something else. Every card that asks a person passes each key through
 * `key` first and answers only while `ready`.
 */
export function createAnswerGuard() {
  let since = Date.now()
  let settled = false
  let ready = false
  let held = false
  let last = { name: "", at: 0 }
  const quiet = () => Date.now() - since >= ANSWER_QUIET_MS

  return {
    /** Another question took the place of the last one, or a key went to something in front of the card. */
    restart() {
      since = Date.now()
      settled = false
      ready = false
    },
    key(key: Key) {
      const now = Date.now()
      held = key.repeated === true || (ANSWER_KEYS.has(key.name) && last.name === key.name && now - last.at < HELD_MS)
      last = { name: key.name, at: now }
      settled ||= quiet()
      ready = quiet() && !held
      if (!settled || typedText(key) !== undefined) since = now
    },
    /** Whether the key that was just passed in may move or give an answer. */
    ready: () => ready,
    /** Whether the key just passed in lets go of what was chosen: a key that goes to no answer, or one held down. */
    letsGo: (key: Key) => held || !ANSWER_KEYS.has(key.name),
    /** Whether the person had the card in front of them before the key that was just passed in. */
    settled: () => settled,
    /** The same for a click, which passes no key. */
    open: quiet,
  }
}
