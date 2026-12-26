import { describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  VoiceKit,
  allFiles,
  hostedRoute,
  loadPocketConfig,
  providerRoutes,
  readVoiceChoice,
  speakProvider,
  type EngineProcess,
  type PocketConfig,
} from "../src"

const KEY = "sk-test-not-a-real-key"
const shipped = loadPocketConfig()
const sha = (text: string) => createHash("sha256").update(text).digest("hex")

// The shipped config with tiny stand-in files, already on disk and verified.
function downloaded() {
  const dir = mkdtempSync(join(tmpdir(), "voice-kit-"))
  const config: PocketConfig = structuredClone(shipped)
  for (const file of allFiles(config)) {
    file.bytes = file.name.length
    file.sha256 = sha(file.name)
    writeFileSync(join(dir, file.name), file.name)
    writeFileSync(join(dir, `${file.name}.sha256`), file.sha256)
  }
  return { config, dir }
}

function fakeEngine() {
  const sent: { type: string; id?: number }[] = []
  let message = (_: unknown) => {}
  const exits: ((code: number | null, stderr: string) => void)[] = []
  const exit = (code: number) => exits.forEach((listener) => listener(code, "boom"))
  const engine: EngineProcess = {
    pid: 1,
    post(raw) {
      const value = raw as { type: string; id?: number }
      sent.push(value)
      if (value.type === "load") queueMicrotask(() => message({ type: "ready", sampleRate: 24000, loadMs: 1 }))
      if (value.type === "speak")
        queueMicrotask(() => {
          message({ type: "frame", id: value.id, samples: new Float32Array([0.5]), sampleRate: 24000 })
          message({ type: "done", id: value.id, stopped: false })
        })
    },
    onMessage: (listener) => (message = listener),
    onExit: (listener) => exits.push(listener),
    kill: () => queueMicrotask(() => exit(0)),
  }
  return { engine, sent, exit }
}

describe("on this computer", () => {
  test("speaks frames from the engine, and the off switch ends it", async () => {
    const { config, dir } = downloaded()
    const fake = fakeEngine()
    const kit = new VoiceKit({ config, dir, engine: () => fake.engine })
    expect(kit.status()).toEqual({ state: "idle" })
    const frames = await Array.fromAsync(kit.speak("Hello."))
    expect(frames.map((frame) => frame.samples.length)).toEqual([1])
    await kit.setEnabled(false)
    expect(kit.status()).toEqual({ state: "off" })
    expect(kit.childPid()).toBeNull()
    expect(Array.fromAsync(kit.speak("Again."))).rejects.toThrow("off")
  })

  test("a crashed engine is reported, never thrown at the app", async () => {
    const { config, dir } = downloaded()
    const fake = fakeEngine()
    const kit = new VoiceKit({ config, dir, engine: () => fake.engine })
    await kit.prepare()
    fake.exit(2)
    expect(kit.status()).toEqual({ state: "error", reason: "the on-device engine stopped (exit 2): boom" })
  })

  test("a build without the engine says so", () => {
    const { config, dir } = downloaded()
    const kit = new VoiceKit({ config, dir, engine: () => fakeEngine().engine, unavailable: () => "not installed" })
    expect(kit.status()).toEqual({ state: "unavailable", reason: "not installed" })
  })

  test("is the default choice", () => {
    expect(readVoiceChoice(mkdtempSync(join(tmpdir(), "voice-home-")), shipped)).toEqual({
      output: "local",
      voice: "alba",
    })
  })
})

describe("streamed voices", () => {
  test("come from the catalogue: RHOBEAR, then ElevenLabs first", () => {
    expect(hostedRoute({})).toMatchObject({ keyEnv: "RHOBEAR_API_KEY", baseUrl: "https://api.rhobear.ai/v1" })
    expect(providerRoutes({}).map((route) => route.id)).toEqual(["elevenlabs", "deepinfra", "openai-compatible"])
    expect(providerRoutes({ RHO_TTS_BASE_URL: "https://tts.example.test/v1" })[2]!.baseUrl).toBe(
      "https://tts.example.test/v1",
    )
  })

  test("ElevenLabs sends the key in xi-api-key and a refusal never repeats it", async () => {
    const seen: { url: string; headers: Headers }[] = []
    const answer = (status: number) =>
      (async (url: string, init: RequestInit) => {
        seen.push({ url, headers: new Headers(init.headers) })
        return new Response(status === 200 ? new Uint8Array(4) : `bad key ${KEY}`, { status })
      }) as unknown as typeof fetch
    const route = { kind: "elevenlabs", label: "ElevenLabs", baseUrl: "https://x.test/v1", key: KEY, model: "m", voice: "V1" } as const
    const frame = await speakProvider(route, "Hi.", { fetch: answer(200) })
    expect(frame.sampleRate).toBe(24000)
    expect(seen[0]!.url).toBe("https://x.test/v1/text-to-speech/V1?output_format=pcm_24000")
    expect(seen[0]!.headers.get("xi-api-key")).toBe(KEY)
    const refused = await speakProvider(route, "Hi.", { fetch: answer(401) }).catch((error: Error) => error)
    expect((refused as Error).message).toBe("ElevenLabs refused the key")
  })
})
