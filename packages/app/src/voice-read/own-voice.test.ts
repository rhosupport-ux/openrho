import { expect, test } from "bun:test"
import type { ServerApi } from "@/runtime/server/api"
import type { VoicePlatform } from "@/runtime/platform/voice"
import { withOwnVoice } from "./own-voice"

type Speech = ServerApi["experimental"]["voice"]["speech"]

type Event = ReturnType<Speech> extends AsyncIterable<infer Item> ? Item : never

const base64 = (values: number[]) => btoa(String.fromCharCode(...values))

const mouth = { maker: "openrouter", model: "eleven", voice: "george" }

const desktop = {
  state: async () => ({ state: { output: "local" } }),
  speakStart: async () => 7,
  speakNext: async () => ({ done: true, error: "the desktop's" }),
  stop: async () => {},
} as unknown as VoicePlatform

function maker(answers: Event[][]) {
  const asked: { text: string; format?: string; maker: string; voice?: string; stopped: () => boolean }[] = []

  const speech = async function* (input, options) {
    asked.push({ ...input, stopped: () => !!options?.signal?.aborted })
    yield* answers[asked.length - 1] ?? []
  } satisfies Speech as Speech

  return { asked, speech: () => speech }
}

const all = async (voice: VoicePlatform, id: number) => {
  const heard = []

  while (true) {
    const chunk = await voice.speakNext(id)
    heard.push(chunk)

    if (chunk.done) return heard
  }
}

const start = { type: "speech.start", format: "pcm", sampleRate: 44_100, channels: 1 } as const

const done = { type: "speech.audio.done" } as const

test("a maker's sound is handed on in whole samples at its own rate, one sentence after the other", async () => {
  const { asked, speech } = maker([
    [
      start,
      { type: "speech.audio.delta", audio: base64([1, 2, 3]) },
      { type: "speech.audio.delta", audio: base64([4]) },
      done,
    ],
    [start, { type: "speech.audio.delta", audio: base64([5, 6]) }, done],
  ])

  const voice = withOwnVoice(desktop, { mouth: () => mouth, speech })

  const heard = await all(
    voice,
    await voice.speakStart("**The first sentence is this one.** The second comes after it, then."),
  )

  expect(heard.map((chunk) => [chunk.sampleRate, chunk.samples && [...chunk.samples]])).toEqual([
    [44_100, [1, 2, 3, 4]],
    [44_100, [5, 6]],
    [undefined, undefined],
  ])
  expect(asked.map((ask) => [ask.maker, ask.voice, ask.format, ask.text])).toEqual([
    ["openrouter", "george", "pcm", "The first sentence is this one."],
    ["openrouter", "george", "pcm", "The second comes after it, then."],
  ])
})

test("sound that is not raw is opened once it is whole", async () => {
  const { speech } = maker([
    [{ type: "speech.start", format: "mp3" }, { type: "speech.audio.delta", audio: base64([9, 8, 7]) }, done],
  ])

  const voice = withOwnVoice(desktop, { mouth: () => mouth, speech }, async (sound) => ({
    done: false,
    sampleRate: 24_000,
    samples: sound,
  }))

  expect((await all(voice, await voice.speakStart("Hello.")))[0]?.samples).toEqual(Uint8Array.from([9, 8, 7]))
})

test("the maker's own words say what went wrong, and a stream that just ends is no success", async () => {
  const { speech } = maker([
    [start, { type: "error", code: "no_credit", message: "ElevenLabs says your credit there is used up." }],
    [start, { type: "speech.audio.delta", audio: base64([1, 2]) }],
  ])

  const voice = withOwnVoice(desktop, { mouth: () => mouth, speech })

  expect((await all(voice, await voice.speakStart("Hello."))).at(-1)?.error).toContain("used up")
  expect((await all(voice, await voice.speakStart("Hello."))).at(-1)?.error).toContain("broke off")
})

test("stopping ends the maker's work, and without a choice the desktop speaks", async () => {
  let chosen: typeof mouth | undefined = mouth
  const { asked, speech } = maker([[start, { type: "speech.audio.delta", audio: base64(Array(5000).fill(1)) }, done]])
  const voice = withOwnVoice(desktop, { mouth: () => chosen, speech })
  const id = await voice.speakStart("Hello.")
  await voice.speakNext(id)
  await voice.stop()
  expect([asked[0]!.stopped(), await voice.speakNext(id)]).toEqual([true, { done: true }])
  expect((await voice.state()).state?.output).toBe("provider")

  chosen = undefined
  expect(await voice.speakStart("Hello.")).toBe(7)
  expect((await voice.speakNext(7)).error).toBe("the desktop's")
})
