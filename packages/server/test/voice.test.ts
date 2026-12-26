import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { Voice } from "@openrho/core/voice"
import { VoiceMakers } from "@openrho/core/voice-makers"
import { makeLocationNode } from "@openrho/util/effect/app-node"
import { Effect, Layer, Stream } from "effect"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

const voice = makeLocationNode({
  service: Voice.Service,
  layer: Layer.succeed(
    Voice.Service,
    Voice.Service.of({
      models: () =>
        Effect.succeed({
          models: [
            {
              model: "gpt-live-1",
              name: "GPT-Live 1",
              engine: "openai-live",
              provider: "openai",
              transports: ["webrtc"],
              available: true,
            },
            {
              model: "gpt-realtime-2.1",
              name: "GPT-Realtime-2.1",
              engine: "openai-realtime",
              provider: "openai",
              transports: ["webrtc", "websocket"],
              available: true,
            },
            {
              model: "grok-voice-3.0",
              name: "Grok Voice 3.0",
              engine: "xai-realtime",
              provider: "xai",
              transports: ["websocket"],
              available: false,
            },
            {
              model: "gemini-3.8-live",
              name: "Gemini 3.8 Live",
              engine: "gemini-live",
              provider: "google",
              transports: ["websocket"],
              available: false,
            },
          ],
          default: "gpt-live-1",
        }),
      session: (input) => {
        if (input.model === "invalid")
          return Effect.fail(new Voice.InvalidRequestError({ message: "Unsupported voice model" }))
        if (input.model === "unavailable")
          return Effect.fail(new Voice.UnavailableError({ message: "OpenAI API key is required", service: "openai" }))
        return Effect.succeed(
          input.transport.type === "webrtc"
            ? { type: "webrtc" as const, sdp: `answer:${input.model}:${input.transport.sdp}` }
            : {
                type: "websocket" as const,
                url: `wss://api.x.ai/v1/realtime?model=${input.model}`,
                token: "ek_test",
                expiresAt: 1760000000,
              },
        )
      },
    }),
  ),
  deps: [],
})

it.live("routes experimental voice models and session endpoints", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-voice-endpoint-")))
    const global = path.join(tmp.path, "global")
    yield* Effect.promise(() => fs.mkdir(global))
    const handler = yield* ServerFetch.make(
      {
        database: { path: ":memory:" },
        config: { directory: global },
        fs: { filewatcher: false },
        models: { fetch: false },
      },
      { overrides: [Voice.node.replace(voice)] },
    )
    const modelsRes = yield* Effect.promise(() =>
      handler(new Request("http://openrho.local/api/experimental/voice/models")),
    )
    expect(modelsRes.status).toBe(200)
    expect(yield* Effect.promise(() => modelsRes.json())).toEqual({
      data: {
        models: [
          {
            model: "gpt-live-1",
            name: "GPT-Live 1",
            engine: "openai-live",
            provider: "openai",
            transports: ["webrtc"],
            available: true,
          },
          {
            model: "gpt-realtime-2.1",
            name: "GPT-Realtime-2.1",
            engine: "openai-realtime",
            provider: "openai",
            transports: ["webrtc", "websocket"],
            available: true,
          },
          {
            model: "grok-voice-3.0",
            name: "Grok Voice 3.0",
            engine: "xai-realtime",
            provider: "xai",
            transports: ["websocket"],
            available: false,
          },
          {
            model: "gemini-3.8-live",
            name: "Gemini 3.8 Live",
            engine: "gemini-live",
            provider: "google",
            transports: ["websocket"],
            available: false,
          },
        ],
        default: "gpt-live-1",
      },
    })

    const post = (body: unknown) =>
      Effect.promise(() =>
        handler(
          new Request("http://openrho.local/api/experimental/voice/session", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
          }),
        ),
      )

    const rtcRes = yield* post({
      model: "gpt-live-1",
      session: { voice: "marin" },
      transport: { type: "webrtc", sdp: "v=0", dcid: 4 },
    })
    expect(rtcRes.status).toBe(200)
    expect(yield* Effect.promise(() => rtcRes.json())).toEqual({
      data: { transport: { type: "webrtc", sdp: "answer:gpt-live-1:v=0" } },
    })

    const wsRes = yield* post({ model: "grok-voice-3.0", transport: { type: "websocket" } })
    expect(wsRes.status).toBe(200)
    expect(yield* Effect.promise(() => wsRes.json())).toEqual({
      data: {
        transport: {
          type: "websocket",
          url: "wss://api.x.ai/v1/realtime?model=grok-voice-3.0",
          token: "ek_test",
          expiresAt: 1760000000,
        },
      },
    })

    expect((yield* post({ model: "invalid", transport: { type: "websocket" } })).status).toBe(400)
    expect((yield* post({ model: "unavailable", transport: { type: "websocket" } })).status).toBe(503)
  }),
)

const heard: VoiceMakers.TranscriptionInput[] = []
const makers = makeLocationNode({
  service: VoiceMakers.Service,
  layer: Layer.succeed(
    VoiceMakers.Service,
    VoiceMakers.Service.of({
      makers: () => Effect.succeed([{ id: "openrouter", name: "OpenRouter", ready: true, speaks: true, hears: true }]),
      models: (maker) =>
        maker === "openrouter"
          ? Effect.succeed({ readAt: 5, speech: [{ id: "a/b", name: "B", formats: ["mp3"] }], transcription: [] })
          : Effect.fail(new VoiceMakers.MakerError({ code: "no_key", message: "There is no key." })),
      voices: (_, model) => Effect.succeed([{ id: "ann", name: model ?? "" }]),
      speak: (input) =>
        input.text === "poor"
          ? Effect.fail(new VoiceMakers.MakerError({ code: "no_credit", message: "Used up." }))
          : Effect.succeed(
              Stream.make(
                { type: "speech.start" as const, format: "pcm", sampleRate: 24000, channels: 1 },
                { type: "speech.audio.delta" as const, audio: new Uint8Array([1, 2, 3]) },
                { type: "speech.audio.done" as const },
              ),
            ),
      transcribe: (input) =>
        Effect.sync(() => {
          heard.push(input)
          return { text: "Good morning.", seconds: 2 }
        }),
    }),
  ),
  deps: [],
})

it.live("speaks and writes down through the makers a person has keys for", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-voice-makers-")))
    const global = path.join(tmp.path, "global")
    yield* Effect.promise(() => fs.mkdir(global))
    const handler = yield* ServerFetch.make(
      {
        database: { path: ":memory:" },
        config: { directory: global },
        fs: { filewatcher: false },
        models: { fetch: false },
      },
      { overrides: [VoiceMakers.node.replace(makers)] },
    )
    const ask = (url: string, init?: RequestInit) =>
      Effect.promise(async () => {
        const answer = await handler(new Request(`http://openrho.local/api/experimental/voice/${url}`, init))
        return { status: answer.status, type: answer.headers.get("content-type"), text: await answer.text() }
      })
    const json = (body: unknown) => ({
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })

    expect(JSON.parse((yield* ask("makers")).text).data.makers[0].id).toBe("openrouter")
    expect(JSON.parse((yield* ask("makers/openrouter/models")).text)).toEqual({
      data: { readAt: 5, speech: [{ id: "a/b", name: "B" }], transcription: [] },
    })
    const none = yield* ask("makers/elevenlabs/models")
    expect([none.status, JSON.parse(none.text).code]).toEqual([409, "no_key"])
    expect(JSON.parse((yield* ask("makers/openrouter/voices?model=a%2Fb")).text).data.voices[0].name).toBe("a/b")

    const spoken = yield* ask("speech", json({ maker: "openrouter", model: "a/b", text: "Hello." }))
    expect(spoken.type).toContain("text/event-stream")
    expect(
      spoken.text
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => JSON.parse(line.slice(5))),
    ).toEqual([
      { type: "speech.start", format: "pcm", sampleRate: 24000, channels: 1 },
      { type: "speech.audio.delta", audio: "AQID" },
      { type: "speech.audio.done" },
    ])
    const poor = yield* ask("speech", json({ maker: "openrouter", model: "a/b", text: "poor" }))
    expect([poor.status, JSON.parse(poor.text)]).toMatchObject([402, { code: "no_credit", message: "Used up." }])

    const written = yield* ask("transcription?maker=openrouter&model=a%2Fhear&language=en", {
      method: "POST",
      headers: { "content-type": "audio/mp4" },
      body: new Uint8Array([9, 8, 7]),
    })
    expect(JSON.parse(written.text)).toEqual({ data: { text: "Good morning.", seconds: 2 } })
    expect(heard[0]).toEqual({
      maker: "openrouter",
      model: "a/hear",
      language: "en",
      audio: new Uint8Array([9, 8, 7]),
      mediaType: "audio/mp4",
    })
    yield* ask("transcription?maker=openrouter&model=x", { method: "POST", body: new Uint8Array([1]) })
    expect(heard[1]).toMatchObject({ model: "x", mediaType: undefined, audio: new Uint8Array([1]) })
    expect((yield* ask("transcription?model=x", { method: "POST", body: new Uint8Array([1]) })).status).toBe(400)
  }),
)
