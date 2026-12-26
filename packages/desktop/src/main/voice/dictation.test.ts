import { expect, test } from "bun:test"
import { mkdtempSync, writeFileSync, mkdirSync, truncateSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Schema } from "effect"
import { loadDictationConfig, loadTurnConfig, type EngineProcess } from "@openrho/voice-kit"
import { DictationNext, DictationState } from "../../shared/ipc-rpc/voice"
import { createDictationService } from "./dictation"

type TestMessage = {
  type: string
  id?: number
  samples?: Float32Array
  settings?: { threshold: number; pauseMs: number; interruptMs: number }
  settled?: string
  live?: string
  text?: string
  speaking?: boolean
}

function setup(
  options: { downloaded?: boolean; signedIn?: boolean; unavailable?: boolean; fetch?: typeof fetch } = {},
) {
  const home = mkdtempSync(join(tmpdir(), "desktop-dictation-"))
  const { model } = loadDictationConfig()
  const turn = loadTurnConfig()

  if (options.downloaded) {
    mkdirSync(join(home, model.id))
    mkdirSync(join(home, turn.model.id))
    // Files of the pinned size (sparse) with their markers: what a finished download leaves.
    Object.values(model.files).forEach((file) => {
      const path = join(home, model.id, file.name)
      writeFileSync(path, "")
      truncateSync(path, file.bytes)
      writeFileSync(`${path}.sha256`, file.sha256)
    })
    const path = join(home, turn.model.id, turn.model.file.name)
    writeFileSync(path, "")
    truncateSync(path, turn.model.file.bytes)
    writeFileSync(`${path}.sha256`, turn.model.file.sha256)
  }

  const fake = () => {
    const sent: TestMessage[] = []
    const listeners: ((message: TestMessage) => void)[] = []

    const process: EngineProcess = {
      pid: 1,
      // SAFETY: this fake engine accepts only this suite's process-local test messages.
      post: (message) => void sent.push(message as TestMessage),
      onMessage: (listener) => void listeners.push(listener),
      onExit() {},
      kill() {},
    }

    return { sent, process, say: (message: TestMessage) => listeners.forEach((listener) => listener(message)) }
  }

  const dictation = fake()
  const turning = fake()

  return {
    home,
    sent: dictation.sent,
    turnSent: turning.sent,
    say: dictation.say,
    turnSay: turning.say,
    service: createDictationService({
      home,
      engine: () => dictation.process,
      turnEngine: () => turning.process,
      fetch: options.fetch,
      unavailable: () => (options.unavailable ? "not in this build" : null),
      hosted: {
        ready: () => !!options.signedIn,
        route: async () => {
          throw new Error("no key")
        },
      },
    }),
  }
}

test("signed out it is this computer, and says what it has to fetch first", () => {
  const state = setup().service.state()
  expect(state).toMatchObject({ source: "local", hostedReady: false, local: { state: "needs_download" } })
  expect(() => Schema.encodeUnknownSync(Schema.toCodecJson(DictationState.successSchema))(state)).not.toThrow()
})

test("signing in alone spends nothing: RHOBEAR is used when chosen, or when this computer cannot", () => {
  const run = setup({ signedIn: true })
  expect(run.service.state().source).toBe("local")
  expect(run.service.choose("rhobear").source).toBe("rhobear")
  expect(setup({ signedIn: true, unavailable: true }).service.state().source).toBe("rhobear")
  const out = setup()
  expect(out.service.choose("rhobear").source).toBe("local")
})

test("sound goes to the engine and the newest words come back, then the end", async () => {
  const run = setup({ downloaded: true })
  const id = run.service.start()
  run.service.hear(id, new Uint8Array(new Int16Array([16384, -32768]).buffer))
  await Bun.sleep(1)
  expect(run.sent.map((message) => message.type)).toEqual(["load", "start", "hear"])
  expect([...run.sent[2]!.samples!]).toEqual([0.5, -1])
  run.say({ type: "words", id: 1, settled: "", live: "he" })
  run.say({ type: "words", id: 1, settled: "", live: "hello" })
  const first = await run.service.next(id)
  expect(first).toMatchObject({ type: "words", live: "hello" })
  expect(() =>
    Schema.encodeUnknownSync(Schema.toCodecJson(DictationNext.successSchema))({ event: first }),
  ).not.toThrow()
  const last = run.service.next(id)
  run.service.finish(id)
  run.say({ type: "done", id: 1, text: "Hello." })
  expect(await last).toMatchObject({ type: "done", text: "Hello." })
  expect(await run.service.next(id)).toBeUndefined()
})

test("Silero hears the same sound and its pause finishes the recognizer", async () => {
  const run = setup({ downloaded: true })
  const id = run.service.start({ threshold: 0.65, pauseMs: 900, interruptMs: 180 })
  run.service.hear(id, new Uint8Array(new Int16Array([16384, -32768]).buffer))
  await Bun.sleep(1)
  expect(run.turnSent.map((message) => message.type)).toEqual(["load", "start", "hear"])
  expect(run.turnSent[1]).toMatchObject({ settings: { threshold: 0.65, pauseMs: 900, interruptMs: 180 } })
  expect([...run.turnSent[2]!.samples!]).toEqual([0.5, -1])

  run.turnSay({ type: "speech", id: 1, speaking: true })
  expect(await run.service.next(id)).toEqual({ type: "speech", speaking: true })
  run.turnSay({ type: "speech", id: 1, speaking: false })
  run.turnSay({ type: "done", id: 1 })
  expect(await run.service.next(id)).toEqual({ type: "speech", speaking: false })
  expect(run.sent.at(-1)?.type).toBe("finish")
  run.say({ type: "done", id: 1, text: "Hello." })
  expect(await run.service.next(id)).toEqual({ type: "done", text: "Hello." })
})

test("in a talk nothing is written down until somebody speaks, and the start of the first word is kept", async () => {
  const run = setup({ downloaded: true })
  const id = run.service.start({ threshold: 0.5, pauseMs: 800, interruptMs: 120 })
  const second = (value: number) => new Uint8Array(new Int16Array(16_000).fill(value).buffer)
  const written = () => run.sent.filter((message) => message.type === "hear").map((message) => message.samples!)

  for (let count = 0; count < 90; count++) run.service.hear(id, second(0))
  run.service.hear(id, second(8192))
  await Bun.sleep(1)
  expect(run.turnSent.filter((message) => message.type === "hear")).toHaveLength(91)
  expect(written()).toEqual([])

  run.turnSay({ type: "speech", id: 1, speaking: true })
  run.service.hear(id, second(16384))
  await Bun.sleep(1)
  expect(written().map((samples) => [samples.length, samples[0]])).toEqual([
    [16_000, 0.25],
    [16_000, 0.5],
  ])
})

test("a cancelled dictation ends what waits on it, and a failed start is told", async () => {
  const run = setup({ downloaded: true })
  const id = run.service.start()
  await Bun.sleep(1)
  const waiting = run.service.next(id)
  run.service.cancel(id)
  expect(await waiting).toBeUndefined()

  const hosted = setup({ signedIn: true })
  hosted.service.choose("rhobear")
  expect(await hosted.service.next(hosted.service.start())).toEqual({ type: "error", message: "no key" })
})

test("a fresh install fetches no model until the person asks for dictation", async () => {
  let asked = 0

  // SAFETY: the download reads only the status of a refused answer.
  const count: typeof fetch = async () => {
    asked++

    return new Response(null, { status: 503 })
  }

  const run = setup({ fetch: count })
  await run.service.keepReady(1)
  expect(asked).toBe(0)
})

test("once asked for, the model is fetched again after a failure, until it is cancelled", async () => {
  let asked = 0

  // SAFETY: the download reads only the status of a refused answer.
  const offline: typeof fetch = async () => {
    asked++

    return new Response(null, { status: 503 })
  }

  const run = setup({ fetch: offline })
  await run.service.download()
  const over = run.service.keepReady(5)

  while (asked < 3) await new Promise((resolve) => setTimeout(resolve, 5))

  run.service.cancelDownload()
  await over
  const stopped = asked
  await new Promise((resolve) => setTimeout(resolve, 40))
  expect(asked).toBe(stopped)
})

test("nothing is fetched by itself when it is there, cannot run here, or RHOBEAR was chosen", async () => {
  let asked = 0

  // SAFETY: as above.
  const count: typeof fetch = async () => {
    asked++

    return new Response(null, { status: 503 })
  }

  await setup({ downloaded: true, fetch: count }).service.keepReady(1)
  await setup({ unavailable: true, fetch: count }).service.keepReady(1)
  const hosted = setup({ signedIn: true, fetch: count })
  hosted.service.choose("rhobear")
  await hosted.service.keepReady(1)
  expect(asked).toBe(0)
})

test("choosing RHOBEAR while the model is on its way stops the download", async () => {
  let stopped = false

  // SAFETY: the download reads nothing of an answer that never comes.
  const slow: typeof fetch = (_url, init) =>
    new Promise<Response>((_, reject) =>
      init?.signal?.addEventListener("abort", () => {
        stopped = true
        reject(new Error("stopped"))
      }),
    )

  const run = setup({ signedIn: true, fetch: slow })
  void run.service.download()
  const over = run.service.keepReady(1)
  await new Promise((resolve) => setTimeout(resolve, 5))
  expect(run.service.state().local.state).toBe("downloading")
  run.service.choose("rhobear")
  await over
  expect([stopped, run.service.state().local.state]).toEqual([true, "needs_download"])
})
