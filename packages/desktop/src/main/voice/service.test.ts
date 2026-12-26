import { describe, expect, test } from "bun:test"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, truncateSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Schema } from "effect"
import { allFiles, loadPocketConfig, type EngineProcess } from "@openrho/voice-kit"
import { VoiceState } from "../../shared/ipc-rpc/voice"
import type { VoiceAccount } from "./account"
import { VoiceService, spokenPieces, spokenText } from "./service"

const KEY = "sk-test-not-a-real-key"

const secrets = {
  available: () => true,
  encrypt: (value: string) => Buffer.from([...value].reverse().join("")),
  decrypt: (value: Buffer) => [...value.toString()].reverse().join(""),
}

function service(
  options: {
    packed?: string
    fetch?: typeof fetch
    available?: boolean
    account?: VoiceAccount
    engine?: () => EngineProcess
  } = {},
) {
  const home = mkdtempSync(join(tmpdir(), "desktop-voice-"))

  return {
    home,
    voice: new VoiceService({
      home,
      packed: options.packed,
      env: {},
      secrets: { ...secrets, available: () => options.available ?? true },
      engine:
        options.engine ??
        (() => {
          throw new Error("no engine in this test")
        }),
      fetch: options.fetch,
      account: options.account,
    }),
  }
}

const drain = async (frames: AsyncGenerator<unknown>) => Array.fromAsync(frames)

/** The voice's files (sparse, at their pinned size) with their markers, as a build packs them. */
function files(leaveOut?: string) {
  const dir = mkdtempSync(join(tmpdir(), "desktop-voice-packed-"))

  for (const file of allFiles(loadPocketConfig())) {
    if (file.name === leaveOut) continue
    writeFileSync(join(dir, file.name), "")
    truncateSync(join(dir, file.name), file.bytes)
    writeFileSync(join(dir, `${file.name}.sha256`), file.sha256)
  }

  return dir
}

describe("desktop voice", () => {
  test("the voice that came with the app needs no download, and replaces one fetched earlier", () => {
    expect(service().voice.state().status.state).toBe("needs_download")
    expect(service({ packed: files() }).voice.state().status.state).toBe("idle")

    const home = mkdtempSync(join(tmpdir(), "desktop-voice-"))
    const fetched = join(home, loadPocketConfig().model.id)
    mkdirSync(fetched)
    writeFileSync(join(home, "keys.json"), "{}")

    const make = (packed: string) =>
      new VoiceService({
        home,
        packed,
        secrets,
        engine: () => {
          throw new Error("none")
        },
      })

    make(files("vocab.json"))
    expect(existsSync(fetched)).toBe(true)
    make(files())
    expect([existsSync(fetched), existsSync(join(home, "keys.json"))]).toEqual([false, true])
  })

  test("a build without all of it fetches it, as before", () => {
    expect(service({ packed: files("vocab.json") }).voice.state().status.state).toBe("needs_download")
  })

  test("starts on this computer, with ElevenLabs first among the providers", () => {
    const state = service().voice.state()
    expect(state.output).toBe("local")
    expect(state.providers.map((row) => row.id)).toEqual(["elevenlabs", "deepinfra", "openai-compatible"])
    expect(state.hostedReady).toBe(false)
  })

  test("a key is stored encrypted and never handed back", () => {
    const { home, voice } = service()
    const state = voice.saveKey("elevenlabs", KEY)
    expect(state.providers[0]!.ready).toBe(true)
    expect(JSON.stringify(state)).not.toContain(KEY)
    expect(readFileSync(join(home, "keys.json"), "utf8")).not.toContain(KEY)
    expect(voice.saveKey("elevenlabs", "").providers[0]!.ready).toBe(false)
  })

  test("refuses to keep a key with no key store, and an unknown provider", () => {
    expect(() => service({ available: false }).voice.saveKey("rhobear", KEY)).toThrow("no key store")
    expect(() => service().voice.saveKey("nobody", KEY)).toThrow("Pick a speech provider")
  })

  test("reads through the chosen provider with the saved key", async () => {
    const seen: { url: string; headers: Headers; body: string }[] = []

    const { voice } = service({
      fetch: (async (input, init) => {
        seen.push({ url: String(input), headers: new Headers(init?.headers), body: String(init?.body) })

        return new Response(new Uint8Array(4))
      }) satisfies typeof fetch,
    })

    voice.saveKey("elevenlabs", KEY)
    await voice.choose({ output: "provider", provider: { id: "elevenlabs" } })
    expect(await drain(voice.speak("Say **this** `now`."))).toHaveLength(1)
    expect(seen[0]!.headers.get("xi-api-key")).toBe(KEY)
    expect(JSON.parse(seen[0]!.body).text).toBe("Say this now.")
  })

  test("uses an available local voice for one answer and falls back for an unknown one", async () => {
    const sent: { type: string; voice?: string; id?: number }[] = []
    let hear: Parameters<EngineProcess["onMessage"]>[0] = () => {}

    const fake: EngineProcess = {
      pid: 1,
      post(raw) {
        const value = Schema.decodeUnknownSync(
          Schema.Struct({
            type: Schema.String,
            voice: Schema.optional(Schema.String),
            id: Schema.optional(Schema.Number),
          }),
        )(raw)

        sent.push(value)

        if (value.type === "load") queueMicrotask(() => hear({ type: "ready" }))

        if (value.type === "speak") queueMicrotask(() => hear({ type: "done", id: value.id }))
      },
      onMessage: (listener) => (hear = listener),
      onExit: () => {},
      kill: () => {},
    }

    const { voice } = service({ packed: files(), engine: () => fake })

    await drain(voice.speak("One.", "michael"))
    await drain(voice.speak("Two.", "not-on-this-computer"))
    expect(sent.flatMap((row) => (row.type === "speak" ? [row.voice] : []))).toEqual(["michael", "alba"])
  })

  test("says what is missing, refuses an unsafe address, and is silent when off", async () => {
    const { voice } = service()
    await voice.choose({ output: "rhobear" })
    await expect(drain(voice.speak("Hi."))).rejects.toThrow("Sign in to RHOBEAR")
    await expect(
      voice.choose({ output: "provider", provider: { id: "openai-compatible", baseUrl: "http://example.test/v1" } }),
    ).rejects.toThrow("https")
    await voice.choose({ output: "off" })
    expect(voice.state().status).toEqual({ state: "off" })
    await expect(drain(voice.speak("Hi."))).rejects.toThrow("Voice is off")
  })

  test("leaves code and links out of what it reads", () => {
    expect(spokenText("# Done\n```js\nx()\n```\nSee [the page](https://x.test).")).toBe(
      "Done\na code block.\nSee the page.",
    )
  })
})

// The window gets the state through the IPC contract, which carries JSON only: one `undefined` field
// fails the whole reply and Settings > Voice stays empty.
describe("desktop voice over IPC", () => {
  test("the state encodes, before and after choosing a provider", async () => {
    const encode = Schema.encodeUnknownSync(Schema.toCodecJson(VoiceState.successSchema))
    const voice = service().voice
    expect(() => encode({ state: voice.state() })).not.toThrow()
    const chosen = await voice.choose({ output: "provider", provider: { id: "elevenlabs" } })
    expect(() => encode({ state: chosen })).not.toThrow()
  })
})

// Somebody already signed in to RHOBEAR does not paste a key.
test("a long reply is asked for in pieces: the first sentence at once, none too long for a service", () => {
  const long = Array.from({ length: 40 }, (_, index) => `This is sentence number ${index} of the long answer.`)
  const pieces = spokenPieces(["It works now, all of it.", ...long].join(" "))
  expect(pieces[0]).toBe("It works now, all of it.")
  expect(pieces.length).toBeGreaterThan(3)
  expect(Math.max(...pieces.map((piece) => piece.length))).toBeLessThanOrEqual(400)
  expect(pieces.join(" ")).toBe(["It works now, all of it.", ...long].join(" "))
  expect(spokenPieces("Yes. That is done.")).toEqual(["Yes. That is done."])
  expect(spokenPieces("x".repeat(1000)).map((piece) => piece.length)).toEqual([400, 400, 200])
})

describe("one of RHOBEAR's own voices", () => {
  test("is asked for by its model and name, and a plain voice takes its place again", async () => {
    const asked: { model: string; voice: string }[] = []

    const { voice } = service({
      fetch: (async (_url: string, init: RequestInit) => {
        asked.push(JSON.parse(String(init.body)))

        return new Response("no", { status: 402 })
      }) as unknown as typeof fetch,
    })

    voice.saveKey("rhobear", KEY)
    const state = await voice.choose({ output: "rhobear", hosted: { model: "rhobear-tts-premium", voice: "june" } })
    expect(state.hosted).toEqual({ model: "rhobear-tts-premium", voice: "june" })
    await expect(drain(voice.speak("Hello."))).rejects.toThrow("credit")
    const plain = await voice.choose({ output: "rhobear", voice: "michael" })
    expect(plain.hosted).toBeUndefined()
    await expect(drain(voice.speak("Hello."))).rejects.toThrow("credit")
    expect(asked.map((row) => [row.model, row.voice])).toEqual([
      ["rhobear-tts-premium", "june"],
      ["rhobear-tts-standard", "michael"],
    ])
    await expect(voice.choose({ output: "rhobear", hosted: { model: "a b", voice: "june" } })).rejects.toThrow()
  })
})

describe("the RHOBEAR voice on the sign-in", () => {
  const account = (cloud: string): VoiceAccount => ({
    cloud: () => cloud,
    key: async () => ({ key: "signin-test-key", cloud, baseUrl: `${cloud}/v1` }),
  })

  const speaking = (cloud: string) => {
    const sent: (string | null)[] = []

    const fetch: typeof globalThis.fetch = async (_input, init) => {
      sent.push(new Headers(init?.headers).get("authorization"))

      return new Response("no", { status: 402 })
    }

    return { sent, ...service({ fetch, account: account(cloud) }) }
  }

  test("is ready with no key, and reads with the sign-in's key", async () => {
    const run = speaking("https://api.rhobear.ai")
    const state = await run.voice.choose({ output: "rhobear" })
    expect([state.hostedReady, state.signedIn, state.hostedKeySaved]).toEqual([true, true, false])
    await drain(run.voice.speak("Hi.")).catch(() => {})
    expect(run.sent).toEqual(["Bearer signin-test-key"])
  })

  test("a pasted key is used instead", async () => {
    const run = speaking("https://api.rhobear.ai")
    await run.voice.choose({ output: "rhobear" })
    run.voice.saveKey("rhobear", KEY)
    await drain(run.voice.speak("Hi.")).catch(() => {})
    expect(run.sent).toEqual([`Bearer ${KEY}`])
  })

  test("a sign-in from another cloud is not sent to this one", async () => {
    const run = speaking("https://staging.example.test")
    const state = await run.voice.choose({ output: "rhobear" })
    expect([state.hostedReady, state.signedIn]).toEqual([false, false])
    await expect(drain(run.voice.speak("Hi."))).rejects.toThrow("Sign in to RHOBEAR")
    expect(run.sent).toEqual([])
  })
})
