import { describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { mkdtempSync } from "node:fs"
import type { AddressInfo } from "node:net"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { WebSocketServer } from "ws"
import {
  createDictationKit,
  listenBaseUrl,
  listenHosted,
  loadDictationConfig,
  type DictationEvent,
  type EngineProcess,
} from "../src"
import { createListening } from "../src/listening"

const RATE = 16_000
const sound = (seconds: number, loud: number) => new Float32Array(Math.round(seconds * RATE)).fill(loud)

// Hears one word for every tenth of a second of sound, named by its loudness, and nothing in silence.
function reader() {
  const clips: number[] = []
  const read = (samples: Float32Array) => {
    clips.push(samples.length / RATE)
    const words = Array.from({ length: Math.floor(samples.length / 1600) }, (_, index) => samples[index * 1600 + 800])
    const last = words.findLastIndex((value) => value > 0.05)

    return {
      text: [...new Set(words.filter((value) => value > 0.05).map((value) => `w${Math.round(value * 10)}`))].join(" "),
      lastWord: last < 0 ? undefined : last / 10,
    }
  }

  return { clips, listening: createListening(read) }
}

describe("listening on this computer", () => {
  test("words show while talking and settle at a pause", () => {
    const { listening } = reader()
    expect(listening.hear(sound(0.2, 0.1))).toBe(false)
    expect(listening.hear(sound(0.4, 0.2))).toBe(true)
    expect(listening.read()).toBe(true)
    expect(listening.words()).toEqual({ settled: "", live: "w1 w2" })
    listening.hear(sound(1.3, 0))
    listening.read()
    expect(listening.words()).toEqual({ settled: "w1 w2", live: "" })
    listening.hear(sound(0.5, 0.3))
    listening.read()
    expect(listening.words()).toEqual({ settled: "w1 w2", live: "w3" })
    expect(listening.finish()).toBe("w1 w2 w3")
  })

  test("silence costs nothing: the clip does not grow while nobody speaks", () => {
    const { clips, listening } = reader()
    Array.from({ length: 60 }).forEach(() => {
      listening.hear(sound(0.5, 0))
      listening.read()
    })
    expect(Math.max(...clips)).toBeLessThan(1.2)
    expect(listening.finish()).toBe("")
  })

  test("a long sentence is cut at its quietest moment and loses no word", () => {
    const { clips, listening } = reader()
    ;[sound(9, 0.1), sound(0.4, 0.01), sound(6, 0.2), sound(3, 0.3)].forEach((samples) => {
      listening.hear(samples)
      listening.read()
    })
    expect(listening.words().settled).toBe("w1")
    expect(Math.max(...clips)).toBeLessThan(16)
    expect(listening.finish()).toBe("w1 w2 w3")
  })
})

function engine() {
  const sent: { type: string; id?: number }[] = []
  const exits: (() => void)[] = []
  const listeners: ((message: unknown) => void)[] = []
  const process: EngineProcess = {
    pid: 1,
    post: (message) => void sent.push(message as (typeof sent)[number]),
    onMessage: (listener) => void listeners.push(listener),
    onExit: (listener) => void exits.push(() => listener(1, "")),
    kill: () => exits.forEach((exit) => exit()),
  }

  return {
    process,
    sent,
    say: (message: unknown) => listeners.forEach((listener) => listener(message)),
    exit: () => exits.forEach((exit) => exit()),
  }
}

function kit(body = "model") {
  const config = structuredClone(loadDictationConfig())
  Object.values(config.model.files).forEach((file) => {
    file.bytes = "model".length
    file.sha256 = createHash("sha256").update("model").digest("hex")
  })
  const fake = engine()

  return {
    ...fake,
    kit: createDictationKit({
      config,
      dir: mkdtempSync(join(tmpdir(), "dictation-")),
      engine: () => fake.process,
      fetch: (async () => new Response(body)) as unknown as typeof fetch,
    }),
  }
}

describe("the dictation model on this computer", () => {
  test("says its size before it is fetched, and is ready after", async () => {
    const { kit: dictation } = kit()
    expect(dictation.status()).toEqual({ state: "needs_download", bytes: 20 })
    expect(() => dictation.start(() => {})).toThrow("not downloaded")
    const fetched = dictation.download()
    expect(dictation.status().state).toBe("downloading")
    await fetched
    expect(dictation.status()).toEqual({ state: "ready" })
  })

  test("a file that is not the pinned one is refused, and a cancelled fetch asks again", async () => {
    const wrong = kit("other").kit
    await wrong.download()
    expect(wrong.status()).toMatchObject({ state: "error", reason: expect.stringContaining("SHA-256") })
    const cancelled = kit().kit
    const fetched = cancelled.download()
    cancelled.cancelDownload()
    await fetched
    expect(cancelled.status().state).not.toBe("error")
  })

  test("only the newest dictation is heard, and a crash is told once", async () => {
    const run = kit()
    await run.kit.download()
    const first: DictationEvent[] = []
    const second: DictationEvent[] = []
    const old = run.kit.start((event) => first.push(event))
    const now = run.kit.start((event) => second.push(event))
    old.write(sound(0.1, 1))
    now.write(sound(0.1, 1))
    expect(run.sent.map((message) => `${message.type} ${message.id ?? ""}`.trim())).toEqual([
      "load",
      "start 1",
      "cancel 1",
      "start 2",
      "hear 2",
    ])
    run.say({ type: "words", id: 1, settled: "", live: "late" })
    run.say({ type: "words", id: 2, settled: "", live: "hi" })
    run.exit()
    run.exit()
    expect(first).toEqual([])
    expect(second.map((event) => event.type)).toEqual(["words", "error"])
  })
})

describe("dictation through RHOBEAR", () => {
  async function cloud(status?: number) {
    const seen: { auth?: string; path?: string; bytes: number } = { bytes: 0 }
    const server = createServer()
    const sockets = new WebSocketServer({ noServer: true })
    server.on("upgrade", (request, socket, head) => {
      seen.auth = request.headers.authorization
      seen.path = request.url

      if (status) return socket.end(`HTTP/1.1 ${status} No\r\ncontent-length: 0\r\n\r\n`)
      sockets.handleUpgrade(request, socket, head, (ws) =>
        ws.on("message", (data, binary) => {
          if (binary) seen.bytes += (data as Buffer).length

          if (binary)
            return ["Hel", "lo", " wor"].forEach((delta) =>
              ws.send(JSON.stringify({ type: "conversation.item.input_audio_transcription.delta", delta })),
            )

          if (JSON.parse(String(data)).type === "input_audio_buffer.commit")
            ws.send(
              JSON.stringify({
                type: "conversation.item.input_audio_transcription.completed",
                transcript: "Hello world.",
              }),
            )
        }),
      )
    })
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))

    return {
      seen,
      baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
      [Symbol.dispose]: () => server.close(),
    }
  }

  const until = (events: DictationEvent[], type: string) => {
    const check = async (): Promise<void> => {
      if (events.some((event) => event.type === type)) return
      await Bun.sleep(5)

      return check()
    }

    return check()
  }

  test("sound spoken before the line is open is sent, words arrive, and stopping gives the final text", async () => {
    using run = await cloud()
    const events: DictationEvent[] = []
    const session = listenHosted({ baseUrl: run.baseUrl, key: "test-key" }, (event) => events.push(event))
    session.write(sound(0.1, 0.5))
    await until(events, "words")
    session.finish()
    await until(events, "done")
    expect(run.seen).toEqual({ auth: "Bearer test-key", path: "/v1/audio/transcriptions/realtime", bytes: 3200 })
    expect(events.filter((event) => event.type === "words").at(-1)).toEqual({
      type: "words",
      settled: "Hello",
      live: "wor",
    })
    expect(events.at(-1)).toEqual({ type: "done", text: "Hello world." })
  })

  test("no credit says so, once, and never repeats the key", async () => {
    using run = await cloud(402)
    const events: DictationEvent[] = []
    listenHosted({ baseUrl: run.baseUrl, key: "test-key" }, (event) => events.push(event))
    await until(events, "error")
    await Bun.sleep(20)
    expect(events).toEqual([{ type: "error", message: expect.stringContaining("credit") }])
    expect(JSON.stringify(events)).not.toContain("test-key")
  })

  test("its address is data", () => {
    expect(listenBaseUrl({})).toBe("https://proxy.rhobear.ai/v1")
    expect(listenBaseUrl({ RHOBEAR_LISTEN_BASE_URL: "https://x.test/v1" })).toBe("https://x.test/v1")
  })
})
