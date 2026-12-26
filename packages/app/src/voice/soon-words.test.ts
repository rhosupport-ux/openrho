import { expect, test } from "bun:test"
import type { VoicePlatform } from "@/runtime/platform/voice"
import { createSoonWords, saysSoon } from "./soon-words"

const TEXTS = { mmhm: "Mm-hm.", second: "One second.", see: "Let me see.", still: "Still on it." }

/** The voice host as the words use it: one text at a time, in pieces until it says it is done. */
function fakeVoice(onAsk?: (text: string) => void) {
  const asked: string[] = []
  let piece = 0

  // SAFETY: the double answers the two calls the words make; nothing else is reached.
  const voice = {
    speakStart: async (text: string) => {
      asked.push(text)
      onAsk?.(text)
      piece = 0

      return asked.length
    },
    speakNext: async () =>
      piece++ === 0 ? { done: false, sampleRate: 1000, samples: new Uint8Array(2000) } : { done: true },
  } as unknown as VoicePlatform

  return { voice, asked }
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 5))

test("every word is made once, in the talk's voice, and kept for that voice and speed", async () => {
  const { voice, asked } = fakeVoice()
  const words = createSoonWords({ voice, busy: () => false, rate: () => 1 })

  words.prepare("June", TEXTS)
  await settle()

  expect(asked).toEqual([TEXTS.mmhm, TEXTS.second, TEXTS.see, TEXTS.still])
  expect(words.word("June", "mmhm")?.length).toBe(1)
  expect(words.word("Alba", "mmhm")).toBeUndefined()

  words.prepare("June", TEXTS)
  await settle()
  expect(asked).toHaveLength(4)
})

test("nothing is made while a real sentence has the voice", async () => {
  const { voice, asked } = fakeVoice()
  let busy = true
  const words = createSoonWords({ voice, busy: () => busy, rate: () => 1 })

  words.prepare(undefined, TEXTS)
  await settle()
  expect(asked).toEqual([])
  expect(words.word(undefined, "mmhm")).toBeUndefined()

  busy = false
  words.prepare(undefined, TEXTS)
  await settle()
  expect(asked).toHaveLength(4)
  expect(words.word(undefined, "mmhm")?.length).toBe(1)
})

test("a reading that starts while the words are made keeps nothing cut short", async () => {
  let busy = false
  // The first word is asked for, and then a sentence takes the voice.
  const { voice, asked } = fakeVoice(() => {
    busy = true
  })
  const words = createSoonWords({ voice, busy: () => busy, rate: () => 1 })

  words.prepare(undefined, TEXTS)
  await settle()

  expect(asked).toEqual([TEXTS.mmhm])
  expect(words.word(undefined, "mmhm")).toBeUndefined()
})

test("only a talk through an open chat says the short words, so only it has them made", () => {
  expect(saysSoon({ type: "session" })).toBe(true)
  expect(saysSoon({ type: "house" })).toBe(false)
  expect(saysSoon({ type: "realtime" })).toBe(false)
  expect(saysSoon(undefined)).toBe(false)
})
