import { createEffect, createMemo, createSignal, on, untrack } from "solid-js"
import type { Voice, VoiceAnswer, VoiceBox } from "@openrho/plugin/gui"
import type { OrbPhase } from "./shared"

// A person who pressed the orb is about to speak; one who stops this long has asked the question.
const FIRST_WORD_MS = 10_000

const PAUSE_MS = 2_000

/** What was in the box before anything was said. */
type Before = { text: string; draft: boolean }

type Question = {
  from: VoiceBox
  words: string
  answer: VoiceAnswer
  /** The answer that was newest when it was sent: the next one is the answer to it. */
  before?: string
  /** The box was emptied, so it was sent. */
  left: boolean
  started: boolean
}

/** Talking with the orb: press, speak, the question is sent, and the answer is read aloud. Press again to cut in. */
export function createOrbTalk(input: {
  voice: Pick<Voice, "box" | "read" | "stop" | "reading" | "sounding">
  /** Brings the window forward: there is something in it the person has to see. */
  open: () => void
}) {
  const voice = input.voice
  const [question, setQuestion] = createSignal<Question>()
  // The box the orb listens into, until it stops.
  const [heard, setHeard] = createSignal<VoiceBox>()
  const speaking = () => voice.reading() !== undefined
  let before: Before = { text: "", draft: false }

  const phase = createMemo((): OrbPhase => {
    if (heard()?.listening() || voice.box()?.listening()) return "listening"

    if (speaking()) return voice.sounding() ? "speaking" : "thinking"

    return question() || heard()?.waiting() || voice.box()?.working() ? "thinking" : "idle"
  })

  // Words, or something attached without any.
  const draft = (box: VoiceBox): Before =>
    untrack(() => ({ text: box.text(), draft: !!box.text().trim() || box.canSend() }))

  const send = (from: VoiceBox, touched: boolean) => {
    const words = from.text()

    // Nothing was said.
    if (!words.trim() || words === before.text) return

    // Only what was spoken now is sent without a look: the words join a draft that was there and wait for the person,
    // as they do when something was typed meanwhile, something is missing (a model, a sign-in) or the box went out of
    // sight or into shell mode.
    if (touched || before.draft || !from.visible() || !from.canSend()) return input.open()
    const answer = from.follow(words)
    setQuestion({ from, words, answer, before: answer.reply()?.id, left: false, started: false })
    from.send()
  }

  const speak = async (answer: { id: string; text: string }) => {
    if (!(await voice.read(answer.id, answer.text))) input.open()
  }

  createEffect(
    on(
      [heard, () => heard()?.listening(), () => heard()?.trouble(), () => !!heard()?.waiting()],
      ([from, listening, trouble, waiting], earlier) => {
        if (!from) return

        if (waiting) {
          // The window shows how far it is; listening starts by itself.
          if (!earlier?.[3]) input.open()

          return
        }

        // What was typed meanwhile is a draft too.
        if (earlier?.[3]) before = draft(from)

        if (listening) return
        setHeard(undefined)

        if (trouble) input.open()
      },
    ),
  )

  createEffect(
    on(
      [
        question,
        () => question()?.answer.working(),
        () => question()?.answer.reply()?.id,
        () => question()?.from.text(),
      ],
      ([asked, working, reply, text]) => {
        if (!asked) return

        if (working) {
          if (!asked.started) setQuestion({ ...asked, left: true, started: true })

          return
        }

        const answer = untrack(asked.answer.reply)

        if (answer && reply !== asked.before) {
          setQuestion(undefined)

          return void speak(answer)
        }

        if (!asked.left && !text?.trim()) return void setQuestion({ ...asked, left: true })

        // The words came back: it could not be sent, and the window says why.
        if (!asked.started && asked.left && text === asked.words) {
          setQuestion(undefined)

          return input.open()
        }

        // It stopped without an answer: stopped by hand, or an error that the chat shows.
        if (asked.started) setQuestion(undefined)
      },
    ),
  )

  return {
    phase,
    press() {
      const current = untrack(voice.box)

      // No question box on screen: another page is open.
      if (!current) return input.open()

      // Pressed already: it starts by itself, and the window shows how far it is.
      if (untrack(heard) === current && untrack(current.waiting)) return input.open()

      if (untrack(current.listening)) return current.finish()

      if (untrack(speaking)) voice.stop()
      before = draft(current)
      current.listen({ firstWordMs: FIRST_WORD_MS, pauseMs: PAUSE_MS, done: (touched) => send(current, touched) })
      setHeard(current)
    },
    /** The orb was turned off: nothing goes on without it. A dictation the person started themselves does. */
    quiet() {
      untrack(heard)?.cancel()
      setHeard(undefined)
      setQuestion(undefined)

      if (untrack(speaking)) voice.stop()
    },
  }
}
