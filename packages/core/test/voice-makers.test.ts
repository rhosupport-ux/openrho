import { describe, expect, test } from "bun:test"
import { AI } from "@openrho/ai/effect"
import { AIHttpClient } from "@openrho/core/effect/app-node-platform"
import { Credential } from "@openrho/core/credential"
import { Integration } from "@openrho/core/integration"
import { ModelsDev } from "@openrho/core/models-dev"
import { Provider } from "@openrho/core/provider"
import { VoiceLists } from "@openrho/core/voice-lists"
import { VoiceMakers } from "@openrho/core/voice-makers"
import { Effect, Layer, Stream } from "effect"
import { HttpClient, type HttpClientRequest, HttpClientResponse } from "effect/http"
import { testEffect } from "./lib/effect"

const it = testEffect(Layer.empty)

type Answer = (url: URL, request: HttpClientRequest.HttpClientRequest) => Response

const LISTS: Record<string, unknown> = {
  "openrouter.ai/api/v1/models?output_modalities=speech": {
    data: [
      {
        id: "a/talk",
        name: "A: Talk",
        pricing: { prompt: "0.00008", completion: "0" },
        supported_voices: ["ann", "ben"],
      },
      { id: "a/pcm-only", name: "A: Pcm", pricing: { prompt: "0", completion: "0" }, supported_voices: [] },
    ],
  },
  "openrouter.ai/api/v1/models?output_modalities=transcription": {
    data: [{ id: "a/hear", name: "A: Hear", pricing: { prompt: "0.0000277778", completion: "0" } }],
  },
  "openrouter.ai/api/v1/audio/speech/models": {
    data: [
      { id: "a/talk", input_modalities: [{ type: "text", max_characters: 20 }], output_modalities: [] },
      {
        id: "a/pcm-only",
        output_modalities: [
          { type: "speech", supported_parameters: { response_format: { type: "enum", values: ["pcm"] } } },
        ],
      },
    ],
  },
  "home.test/v1/models": { data: [{ id: "kokoro" }, { id: "some-chat-model" }] },
  "home.test/v1/audio/voices": { voices: ["anna", { voice_id: "b", name: "Ben" }] },
}

const stand = (input: {
  keys?: Record<string, string>
  own?: boolean
  answer?: Answer
  signedIn?: { token: string; baseUrl: string }
}) => {
  const asked: { url: string; headers: Record<string, string | undefined>; body: string }[] = []
  const keys = input.keys ?? {}
  const late = { until: 0 }
  const own = {
    ...Provider.Info.empty(Provider.ID.make("home")),
    name: "At home",
    package: "@openrho/ai/providers/openai-compatible",
    settings: { baseURL: "https://home.test/v1" },
  }
  const http = HttpClient.make((request) =>
    Effect.sync(() => {
      const url = new URL(request.url)
      for (const [name, value] of request.urlParams) url.searchParams.append(name, String(value))
      const body = request.body._tag === "Uint8Array" ? new TextDecoder().decode(request.body.body) : ""
      asked.push({ url: url.href, headers: request.headers as Record<string, string>, body })
      const listed = LISTS[url.host + url.pathname + url.search]
      const answer = listed && request.method === "GET" ? Response.json(listed) : input.answer?.(url, request)
      return HttpClientResponse.fromWeb(request, answer ?? new Response("nothing here", { status: 404 }))
    }),
  )
  const client = Layer.succeed(HttpClient.HttpClient, http)
  const unused = () => Effect.die("unused")
  const layer = VoiceMakers.layer.pipe(
    Layer.provide(
      Layer.mergeAll(
        Layer.succeed(VoiceMakers.SignIn, async () => input.signedIn),
        AI.layer.pipe(Layer.provide(client)),
        Layer.succeed(AIHttpClient, http),
        Layer.mock(ModelsDev.Service, { get: () => Effect.succeed([]) }),
        Layer.mock(Provider.Service, {
          get: () => Effect.succeed(undefined),
          available: () => Effect.succeed(input.own ? [own] : []),
        }),
        Layer.mock(Integration.Service, {
          revision: () => 0,
          oauth: { connect: unused, status: unused, complete: unused, cancel: unused },
          command: { connect: unused, status: unused, cancel: unused },
          get: (id) =>
            Effect.sync(() =>
              Date.now() < late.until
                ? undefined
                : {
                    id,
                    name: id,
                    methods: [],
                    connections:
                      id in keys
                        ? [
                            {
                              type: "credential" as const,
                              id: Credential.ID.make(id),
                              label: id,
                              method: "key" as const,
                            },
                          ]
                        : [],
                  },
            ),
          connection: {
            active: unused,
            resolve: (connection) =>
              Effect.sync(() =>
                Credential.Key.make({
                  type: "key",
                  key: keys[connection.type === "env" ? connection.name : connection.id],
                }),
              ),
            key: unused,
            external: unused,
            activate: unused,
            remove: unused,
            status: unused,
          },
        }),
      ),
    ),
  )
  const run = <A, E>(use: (voice: VoiceMakers.Interface) => Effect.Effect<A, E>) =>
    Effect.flatMap(VoiceMakers.Service, use)
  return { asked, keys, late, layer, run }
}

const sound = (chunks: readonly string[], type = "audio/mpeg", broken = false) =>
  new Response(
    new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(new TextEncoder().encode(chunk))
        if (broken) controller.error(new Error("the line fell"))
        else controller.close()
      },
    }),
    { headers: { "content-type": type } },
  )

const events = (voice: VoiceMakers.Interface, input: Partial<VoiceMakers.SpeechInput> = {}) =>
  voice.speak({ maker: "openrouter", model: "a/talk", text: "Hello there.", voice: "ann", ...input }).pipe(
    Effect.flatMap(Stream.runCollect),
    Effect.map((all) => Array.from(all)),
  )

const SECRET = "or-secret-value-1234"

it.live("a maker is ready the moment its key is added, and not after it is taken away", () => {
  const { keys, layer, run } = stand({ own: true })
  return run((voice) =>
    Effect.gen(function* () {
      const before = yield* voice.makers()
      expect(before.map((maker) => [maker.id, maker.ready])).toEqual([
        ["home", true],
        ["elevenlabs", false],
        ["openrouter", false],
        ["deepinfra", false],
        ["openai", false],
      ])
      expect(before[0]).toEqual({
        id: "home",
        name: "At home",
        ownAddress: true,
        ready: true,
        speaks: true,
        hears: false,
      })
      keys.openrouter = SECRET
      const after = yield* voice.makers()
      expect(after.find((maker) => maker.id === "openrouter")).toMatchObject({ ready: true, speaks: true, hears: true })
      expect(JSON.stringify(after)).not.toContain(SECRET)
      delete keys.openrouter
      expect((yield* voice.makers()).find((maker) => maker.id === "openrouter")?.ready).toBe(false)
    }),
  ).pipe(Effect.provide(layer))
})

it.live("right after a start it waits for the providers instead of saying there is no key", () => {
  const { layer, late, run } = stand({ keys: { openrouter: SECRET } })
  late.until = Date.now() + 400
  return run((voice) =>
    Effect.gen(function* () {
      expect((yield* voice.makers()).find((maker) => maker.id === "openrouter")?.ready).toBe(true)
    }),
  ).pipe(Effect.provide(layer))
})

it.live("a refused key is told, a silent maker stays", () => {
  const { layer, run } = stand({
    keys: { elevenlabs: "bad", openai: "good" },
    answer: (url) => new Response("{}", { status: url.host.includes("elevenlabs") ? 401 : 500 }),
  })
  return run((voice) =>
    Effect.gen(function* () {
      const makers = yield* voice.makers()
      expect(makers.find((maker) => maker.id === "elevenlabs")).toMatchObject({ ready: false, problem: "key_refused" })
      expect(makers.find((maker) => maker.id === "openai")).toMatchObject({ ready: true, problem: "maker_down" })
    }),
  ).pipe(Effect.provide(layer))
})

it.live("a list is read once, with the key only in the header", () => {
  const { asked, layer, run } = stand({ keys: { openrouter: SECRET } })
  return run((voice) =>
    Effect.gen(function* () {
      const models = yield* voice.models("openrouter")
      expect(models.speech[0]).toMatchObject({
        id: "a/talk",
        price: { usd: 80, per: "million characters" },
        voices: 2,
        maxCharacters: 20,
      })
      expect(models.transcription[0]?.price).toEqual({ usd: 0.1, per: "hour" })
      expect(yield* voice.voices("openrouter", "a/talk")).toEqual([
        { id: "ann", name: "ann" },
        { id: "ben", name: "ben" },
      ])
      expect(asked).toHaveLength(3)
      expect(asked.every((item) => item.headers.authorization === `Bearer ${SECRET}`)).toBe(true)
      expect(asked.some((item) => item.url.includes(SECRET))).toBe(false)
    }),
  ).pipe(Effect.provide(layer))
})

it.live("speaks as it comes and says done at the end", () => {
  const { asked, layer, run } = stand({ keys: { openrouter: SECRET }, answer: () => sound(["one", "two"]) })
  return run((voice) =>
    Effect.gen(function* () {
      const all = yield* events(voice)
      expect(all[0]).toEqual({ type: "speech.start", format: "mp3" })
      expect(all.at(-1)).toEqual({ type: "speech.audio.done" })
      const heard = all.flatMap((event) =>
        event.type === "speech.audio.delta" ? [new TextDecoder().decode(event.audio)] : [],
      )
      expect(heard.join("")).toBe("onetwo")
      expect(JSON.parse(asked.at(-1)!.body)).toMatchObject({
        model: "a/talk",
        input: "Hello there.",
        voice: "ann",
        response_format: "mp3",
        stream_format: "audio",
      })
    }),
  ).pipe(Effect.provide(layer))
})

it.live("raw sound carries the rate the maker says, also when it has no other format", () => {
  const { asked, layer, run } = stand({
    keys: { openrouter: SECRET },
    answer: () => sound(["1234"], "audio/pcm;rate=44100;channels=1"),
  })
  return run((voice) =>
    Effect.gen(function* () {
      const all = yield* events(voice, { model: "a/pcm-only" })
      expect(all[0]).toEqual({ type: "speech.start", format: "pcm", sampleRate: 44100, channels: 1 })
      expect(JSON.parse(asked.at(-1)!.body).response_format).toBe("pcm")
    }),
  ).pipe(Effect.provide(layer))
})

it.live("a break after the first sound is an error at the end, never done", () => {
  const { layer, run } = stand({ keys: { openrouter: SECRET }, answer: () => sound(["one"], "audio/mpeg", true) })
  return run((voice) =>
    Effect.gen(function* () {
      const result = yield* events(voice).pipe(Effect.result)
      const types = result._tag === "Success" ? result.success.map((event) => event.type) : ["error"]
      expect(types.at(-1)).toBe("error")
      expect(types).not.toContain("speech.audio.done")
    }),
  ).pipe(Effect.provide(layer))
})

it.live("who stops listening stops the maker", () => {
  let stopped = false
  const endless = () =>
    new Response(
      new ReadableStream({
        pull: (controller) => controller.enqueue(new Uint8Array([1, 2])),
        cancel: () => void (stopped = true),
      }),
      { headers: { "content-type": "audio/mpeg" } },
    )
  const { layer, run } = stand({ keys: { openrouter: SECRET }, answer: endless })
  return run((voice) =>
    Effect.gen(function* () {
      const stream = yield* voice.speak({ maker: "openrouter", model: "a/talk", text: "Hello there." })
      expect(yield* stream.pipe(Stream.take(3), Stream.runCount)).toBe(3)
      yield* Effect.sleep("50 millis")
      expect(stopped).toBe(true)
    }),
  ).pipe(Effect.provide(layer))
})

it.live(
  "each way it can fail has its code, and no answer repeats the key",
  () => {
    let status = 200
    let body = ""
    const { keys, layer, run } = stand({ keys: {}, answer: () => new Response(body, { status }) })
    return run((voice) =>
      Effect.gen(function* () {
        const failed = (input?: Partial<VoiceMakers.SpeechInput>) => events(voice, input).pipe(Effect.flip)
        expect((yield* failed()).code).toBe("no_key")
        keys.openrouter = SECRET
        expect((yield* failed({ text: "This text is longer than twenty characters." })).code).toBe("too_long")
        for (const [answer, words, code] of [
          [401, `{"error":{"message":"bad ${SECRET}"}}`, "key_refused"],
          [401, '{"detail":{"status":"quota_exceeded","message":"0 credits"}}', "no_credit"],
          [402, "{}", "no_credit"],
          [429, "{}", "busy"],
          [400, `{"error":{"message":"voice not found at https://x.test with ${SECRET}"}}`, "unsupported"],
          [404, '{"error":{"message":"no such voice"}}', "unsupported"],
          [500, "{}", "maker_down"],
          [200, "", "maker_down"],
        ] as const) {
          status = answer
          body = words
          const error = yield* failed()
          expect([answer, error.code]).toEqual([answer, code])
          expect(error.message).not.toContain(SECRET)
          expect(error.message).not.toContain("https://")
          expect(error.message).toMatch(/^OpenRouter /)
        }
        expect((yield* failed({ maker: "nobody" })).code).toBe("unsupported")
      }),
    ).pipe(Effect.provide(layer))
  },
  30_000,
)

it.live("writes a recording down, also at an address of one's own without a key", () => {
  const { asked, layer, run } = stand({
    own: true,
    answer: () => Response.json({ text: " Good morning. ", duration: 2.4 }),
  })
  return run((voice) =>
    Effect.gen(function* () {
      const audio = new Uint8Array([82, 73, 70, 70])
      const answer = yield* voice.transcribe({ maker: "home", model: "whisper", audio, mediaType: "audio/wav" })
      expect(answer).toEqual({ text: "Good morning.", seconds: 2.4 })
      expect(asked.at(-1)?.url).toBe("https://home.test/v1/audio/transcriptions")
      expect(yield* voice.voices("home")).toEqual([
        { id: "anna", name: "anna" },
        { id: "b", name: "Ben" },
      ])
    }),
  ).pipe(Effect.provide(layer))
})

describe("the makers' lists", () => {
  test("OpenRouter prices: characters, seconds of sound, tokens; a price that can't be by the second is left out", () => {
    const price = VoiceLists.openrouterPrice
    expect(price({ prompt: "0.000015", completion: "0" }, "speech")).toEqual({ usd: 15, per: "million characters" })
    expect(price({ prompt: "0", completion: "0.0025" }, "speech")).toEqual({ usd: 9, per: "hour" })
    expect(price({ prompt: "0.0000005", completion: "0.00001" }, "speech")).toEqual({
      usd: 0.5,
      usdOut: 10,
      per: "million tokens",
    })
    expect(price({ prompt: "0", completion: "0" }, "speech")).toEqual({ usd: 0, per: "million characters" })
    expect(price({ prompt: "0.0001", completion: "0" }, "transcription")).toEqual({ usd: 0.36, per: "hour" })
    expect(price({ prompt: "0.1", completion: "0" }, "transcription")).toBeUndefined()
    expect(price(undefined, "speech")).toBeUndefined()
  })

  test("DeepInfra: what is gone, clones voices or tells speakers apart is not offered", () => {
    const row = (model_name: string, type: string, pricing: object, deprecated: number | null = null) => ({
      model_name,
      type,
      pricing,
      deprecated,
    })
    const characters = { type: "input_character_length", cents_per_input_chars: 0.002 }
    expect(
      VoiceLists.deepinfra([
        row("Q/TTS", "text-to-speech", characters),
        row("Q/TTS-old", "text-to-speech", characters, 1),
        row("Q/TTS-VoiceDesign", "text-to-speech", characters),
        row("Q/ASR", "automatic-speech-recognition", { type: "input_length", cents_per_input_sec: 0.00075 }),
        row("Q/slow", "automatic-speech-recognition", { type: "time", cents_per_sec: 0.05 }),
        row("Q/Diarization", "automatic-speech-recognition", {}),
        row("Q/chat", "text-generation", {}),
      ]),
    ).toEqual({
      speech: [{ id: "Q/TTS", name: "Q/TTS", price: { usd: 20, per: "million characters" } }],
      transcription: [
        { id: "Q/ASR", name: "Q/ASR", price: { usd: 0.027, per: "hour" } },
        { id: "Q/slow", name: "Q/slow" },
      ],
    })
  })

  test("DeepInfra voices are the choices of its voice field", () => {
    const schema = {
      properties: { preset_voice: { type: "array", items: { $ref: "#/definitions/Voice" } } },
      definitions: { Voice: { enum: ["af_bella", "am_adam"] } },
    }
    expect(VoiceLists.deepinfraVoices({ in_schema: schema }).map((voice) => voice.id)).toEqual(["af_bella", "am_adam"])
    expect(VoiceLists.deepinfraVoices({ in_schema: {} })).toEqual([])
  })

  test("ElevenLabs bills credits and has a free sample for each voice", () => {
    expect(
      VoiceLists.elevenlabs(
        [
          {
            model_id: "flash",
            name: "Flash",
            can_do_text_to_speech: true,
            maximum_text_length_per_request: 40000,
            model_rates: { character_cost_multiplier: 0.5 },
          },
          { model_id: "changer", can_do_text_to_speech: false },
        ],
        23,
      ),
    ).toEqual([
      {
        id: "flash",
        name: "Flash",
        price: { credits: 0.5, per: "character" },
        voices: 23,
        maxCharacters: 40000,
        instructions: false,
      },
    ])
    expect(
      VoiceLists.elevenlabsVoices({
        voices: [
          {
            voice_id: "x",
            name: "Mike",
            labels: { gender: "male", accent: "american", language: "en" },
            preview_url: "https://a.test/x.mp3",
          },
        ],
      }),
    ).toEqual([{ id: "x", name: "Mike", about: "male, american", language: "en", sample: "https://a.test/x.mp3" }])
  })

  test("OpenAI: voices by name, listeners that need no live line", () => {
    const list = {
      data: [{ id: "tts-1" }, { id: "gpt-4o-mini-tts" }, { id: "whisper-1" }, { id: "gpt-live-transcribe" }],
    }
    const known = [
      { id: "whisper-1", name: "Whisper" },
      { id: "gpt-live-transcribe", name: "Live" },
      { id: "gone", name: "Gone" },
    ]
    expect(VoiceLists.openai(list, known)).toEqual({
      speech: [
        { id: "tts-1", name: "tts-1", instructions: false },
        { id: "gpt-4o-mini-tts", name: "gpt-4o-mini-tts", instructions: true },
      ],
      transcription: [{ id: "whisper-1", name: "Whisper" }],
    })
  })
})

it.live("a signed-in person is heard by RHOBEAR, with the sign-in's key at the address it is for", () => {
  const app = stand({
    signedIn: { token: "signin-key", baseUrl: "https://proxy.test/v1/" },
    answer: () => Response.json({ text: " fix the door " }),
  })
  return app
    .run((voice) =>
      Effect.gen(function* () {
        const heard = yield* voice.transcribe({
          maker: "rhobear",
          model: "rhobear-asr-fast",
          audio: new Uint8Array([1, 2, 3]),
          mediaType: "audio/wav",
        })
        expect(heard.text).toBe("fix the door")
        expect(app.asked.map((item) => [item.url, item.headers.authorization])).toEqual([
          ["https://proxy.test/v1/audio/transcriptions", "Bearer signin-key"],
        ])
        // Offered by the apps themselves, never a second time among the makers a person adds a key for.
        expect((yield* voice.makers()).map((maker) => String(maker.id))).not.toContain("rhobear")
      }),
    )
    .pipe(Effect.provide(app.layer))
})

it.live("signed out, RHOBEAR hears nothing and says to sign in", () => {
  const app = stand({})
  return app
    .run((voice) =>
      Effect.gen(function* () {
        const failed = yield* voice
          .transcribe({ maker: "rhobear", model: "rhobear-asr-fast", audio: new Uint8Array([1]) })
          .pipe(Effect.flip)
        expect(failed.message).toContain("Sign in to RHOBEAR")
        expect(app.asked).toEqual([])
      }),
    )
    .pipe(Effect.provide(app.layer))
})

it.live("a recording that is too large says so", () => {
  const app = stand({
    signedIn: { token: "signin-key", baseUrl: "https://proxy.test/v1" },
    answer: () => Response.json({ error: { message: "request_too_large" } }, { status: 413 }),
  })
  return app
    .run((voice) =>
      Effect.gen(function* () {
        const failed = yield* voice
          .transcribe({
            maker: "rhobear",
            model: "rhobear-asr-fast",
            audio: new Uint8Array([1, 2, 3]),
            mediaType: "audio/wav",
          })
          .pipe(Effect.flip)
        expect(failed.message).toMatch(/too long|too large/i)
      }),
    )
    .pipe(Effect.provide(app.layer))
})
