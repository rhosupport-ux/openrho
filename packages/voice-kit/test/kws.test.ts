import { describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createKwsKit, loadKwsConfig, type KwsEvent } from "../src"
import { createKwsChild, type KwsMessage, type KwsPort, type KwsSpotter, type KwsStream } from "../src/kws-protocol"

function fakePort() {
  const posted: any[] = []
  const listeners: ((event: { data: KwsMessage }) => void)[] = []
  const port: KwsPort = {
    postMessage: (message) => void posted.push(message),
    on: (_event, listener) => void listeners.push(listener),
  }

  return {
    port,
    posted,
    send: (data: KwsMessage) => listeners.forEach((listener) => listener({ data })),
  }
}

function fakeSpotter() {
  const heard: Float32Array[] = []
  let ready = 0
  let keyword = ""
  const resets: number[] = []
  const streams: KwsStream[] = []
  const configs: unknown[] = []
  const spotter: KwsSpotter = {
    createStream: () => {
      const stream: KwsStream = {
        acceptWaveform: (wave) => {
          heard.push(wave.samples)
          ready += 1
        },
      }
      streams.push(stream)

      return stream
    },
    isReady: () => ready > 0,
    decode: () => void (ready -= 1),
    getResult: () => ({ keyword }),
    reset: () => void resets.push(1),
  }

  return {
    spotter,
    configs,
    heard,
    resets,
    streams,
    hear: (next: string) => void (keyword = next),
  }
}

describe("the ear process", () => {
  test("load makes the spotter with the model's files and the pinned words", () => {
    const run = fakePort()
    const fake = fakeSpotter()
    const seen: unknown[] = []
    createKwsChild(run.port, (config) => {
      seen.push(config)

      return fake.spotter
    })
    run.send({
      type: "load",
      files: { encoder: "e", decoder: "d", joiner: "j", tokens: "t" },
      keywords: "/k/keywords.txt",
      numThreads: 1,
      score: 1.5,
      threshold: 0.2,
    })
    expect(run.posted).toEqual([{ type: "ready" }])
    expect(seen[0]).toMatchObject({
      keywordsFile: "/k/keywords.txt",
      keywordsScore: 1.5,
      keywordsThreshold: 0.2,
      modelConfig: { transducer: { encoder: "e", decoder: "d", joiner: "j" }, tokens: "t" },
    })
  })

  test("a keyword is reported once per stream and the stream starts again", () => {
    const run = fakePort()
    const fake = fakeSpotter()
    createKwsChild(run.port, () => fake.spotter)
    run.send({
      type: "load",
      files: { encoder: "e", decoder: "d", joiner: "j", tokens: "t" },
      keywords: "/k/keywords.txt",
      numThreads: 1,
      score: 1,
      threshold: 0.25,
    })
    run.send({ type: "start", id: 7 })
    fake.hear("HEY_ROW")
    run.send({ type: "hear", id: 7, samples: new Float32Array([0.1, 0.2]) })
    expect(run.posted).toEqual([{ type: "ready" }, { type: "heard", id: 7, keyword: "HEY_ROW" }])
    expect(fake.resets.length).toBe(1)
    expect(fake.heard[0]!.length).toBe(2)
    run.send({ type: "stop", id: 7 })
    run.send({ type: "hear", id: 7, samples: new Float32Array([0.3]) })
    expect(fake.heard.length).toBe(1)
  })

  test("a spotter that cannot load says why, and a start before load is refused", () => {
    const run = fakePort()
    createKwsChild(run.port, () => {
      throw new Error("no model")
    })
    run.send({ type: "start", id: 1 })
    expect(run.posted).toEqual([{ type: "error", id: 1, message: "the ear is not loaded" }])
    run.send({
      type: "load",
      files: { encoder: "e", decoder: "d", joiner: "j", tokens: "t" },
      keywords: "/k/keywords.txt",
      numThreads: 1,
      score: 1,
      threshold: 0.25,
    })
    expect(run.posted.at(-1)).toEqual({ type: "error", id: undefined, message: "no model" })
  })
})

function engine() {
  const sent: any[] = []
  const exits: (() => void)[] = []
  const listeners: ((message: unknown) => void)[] = []
  const process = {
    pid: 1,
    post: (message: unknown) => void sent.push(message),
    onMessage: (listener: (message: unknown) => void) => void listeners.push(listener),
    onExit: (listener: (code: number | null, stderr: string) => void) => void exits.push(() => listener(1, "")),
    kill: () => exits.forEach((exit) => exit()),
  }

  return {
    process,
    sent,
    say: (message: unknown) => listeners.forEach((listener) => listener(message)),
    exit: () => exits.forEach((exit) => exit()),
  }
}

const TOKENS = "▁HE 1\nY 2\n▁ 3\nR 4\nHO 5\nROW 6\n▁RO 7\nE 8\n"

const until = async (check: () => boolean) => {
  if (check()) return
  await Bun.sleep(2)

  return until(check)
}

function kit(body = TOKENS, sha = createHash("sha256").update(body).digest("hex")) {
  const config = structuredClone(loadKwsConfig())
  Object.values(config.model.files).forEach((file) => {
    file.bytes = Buffer.byteLength(body)
    file.sha256 = sha
  })
  const fake = engine()
  const dir = mkdtempSync(join(tmpdir(), "kws-"))

  return {
    ...fake,
    dir,
    kit: createKwsKit({
      config,
      dir,
      engine: () => fake.process,
      fetch: (async () => new Response(body)) as unknown as typeof fetch,
    }),
  }
}

describe("the ear on this computer", () => {
  test("says its size before it is fetched, then loads and listens", async () => {
    const run = kit()
    expect(run.kit.status()).toEqual({ state: "needs_download", bytes: Buffer.byteLength(TOKENS) * 4 })
    const events: KwsEvent[] = []
    const listening = run.kit.listen((event) => events.push(event))
    expect(run.kit.status().state).toBe("downloading")
    await until(() => run.sent.some((message) => message.type === "load"))
    run.say({ type: "ready" })
    await listening
    expect(run.kit.status()).toEqual({ state: "listening" })
    expect(run.sent[0]).toMatchObject({ type: "load", keywords: join(run.dir, "keywords.txt") })
    expect(readFileSync(join(run.dir, "keywords.txt"), "utf8")).toContain("▁HE Y ▁ ROW @HEY_ROW")
    expect(run.sent.at(-1)).toEqual({ type: "start", id: 1 })

    run.say({ type: "heard", id: 1, keyword: "HEY_ROW" })
    expect(events).toEqual([{ type: "heard", keyword: "HEY_ROW" }])
    run.kit.stop()
    expect(run.kit.status()).toEqual({ state: "ready" })
  })

  test("sound before the model is up is kept, and a crash is told once", async () => {
    const run = kit()
    await run.kit.download()
    const events: KwsEvent[] = []
    const listening = run.kit.listen((event) => events.push(event))
    await until(() => run.sent.some((message) => message.type === "load"))
    run.kit.hear(new Float32Array([0.1, 0.2]))
    run.say({ type: "ready" })
    await listening
    expect(run.sent.filter((message) => message.type === "hear")).toEqual([
      { type: "hear", id: 1, samples: new Float32Array([0.1, 0.2]) },
    ])
    run.exit()
    run.exit()
    expect(events).toEqual([{ type: "error", message: expect.stringContaining("the ear stopped") }])
  })

  test("a pause while the model is still fetched does not start the engine", async () => {
    const config = structuredClone(loadKwsConfig())
    Object.values(config.model.files).forEach((file) => {
      file.bytes = Buffer.byteLength(TOKENS)
      file.sha256 = createHash("sha256").update(TOKENS).digest("hex")
    })
    const fake = engine()
    let calls = 0
    let land = () => {}
    const run = createKwsKit({
      config,
      dir: mkdtempSync(join(tmpdir(), "kws-")),
      engine: () => fake.process,
      fetch: (async () => {
        // The first file comes down slowly, while a talk opens and pauses the ear.
        if (calls++ === 0) return new Promise<Response>((resolve) => (land = () => resolve(new Response(TOKENS))))

        return new Response(TOKENS)
      }) as unknown as typeof fetch,
    })

    const listening = run.listen(() => {})
    expect(run.status().state).toBe("downloading")
    // A talk opens while the model is still coming.
    run.stop()
    land()

    // Answer a start that should never happen, so the test says what it saw instead of waiting for it.
    let settled = false
    void listening.then(() => (settled = true))
    for (let pass = 0; pass < 250 && !settled && !fake.sent.some((message) => message.type === "load"); pass++)
      await Bun.sleep(2)
    fake.say({ type: "ready" })
    await listening

    expect(fake.sent).toEqual([])
    expect(run.status()).toEqual({ state: "ready" })
  })

  test("a file that is not the pinned one is refused, and stopping ends the process", async () => {
    const wrong = kit(TOKENS, "0".repeat(64)).kit
    await expect(wrong.listen(() => {})).rejects.toThrow("SHA-256")
    expect(wrong.status()).toMatchObject({ state: "error" })
    const run = kit()
    await run.kit.download()
    const listening = run.kit.listen(() => {})
    await until(() => run.sent.some((message) => message.type === "load"))
    run.say({ type: "ready" })
    await listening
    run.kit.stop()
    expect(run.sent.at(-1)).toEqual({ type: "stop", id: 1 })
  })

  test("the shipped config pins every file and reads Apache-2.0", () => {
    const config = loadKwsConfig()
    expect(config.model.licence).toBe("Apache-2.0")
    expect(config.keywords.map((keyword) => keyword.display)).toEqual(["HEY_RHO", "HEY_ROW", "HEY_ROE"])
    expect(
      Object.values(config.model.files).every((file) => /^https:\/\//.test(file.url) && file.sha256.length === 64),
    ).toBe(true)
  })
})

// "Hey Rho" and "Hey, row" are one sound: only what comes after tells them apart, so the ear waits for a breath.
test("the ear wakes only when the call is followed by a breath, not on a run-on \"hey, row the boat\"", () => {
  const run = fakePort()
  let made: { numTrailingBlanks?: number } | undefined
  createKwsChild(run.port, (config) => {
    made = config as { numTrailingBlanks?: number }
    return fakeSpotter().spotter
  })
  run.send({ type: "load", files: { encoder: "e", decoder: "d", joiner: "j", tokens: "t" }, keywords: "k", numThreads: 1, score: 1, threshold: 0.2 })
  // 8 frames of 40 ms. Measured 25 Dec: run-on lines woke it 39 of 42 at 2 frames, 2 of 42 at 8.
  expect(made?.numTrailingBlanks).toBe(8)
})
