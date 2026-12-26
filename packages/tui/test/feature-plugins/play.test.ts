import { expect, test } from "bun:test"
import { lastAnswer, playRequest, sound, speedOf } from "../../src/feature-plugins/prompt/play-sound"

const s16 = (...values: number[]) => new Uint8Array(Int16Array.from(values).buffer)

test("what was typed after /play", () => {
  expect(playRequest("")).toEqual({ type: "toggle" })
  expect(playRequest("  STOP ")).toEqual({ type: "stop" })
  expect(playRequest("voice")).toEqual({ type: "voice" })
  expect(playRequest("1.5")).toEqual({ type: "speed", speed: 1.5 })
  expect(playRequest("2x")).toEqual({ type: "speed", speed: 2 })
  expect(playRequest("9")).toEqual({ type: "help" })
  expect(playRequest("loud")).toEqual({ type: "help" })
  expect(speedOf(undefined)).toBe(1)
})

test("the last answer is the newest assistant message that says something", () => {
  expect(lastAnswer([])).toBeUndefined()
  expect(
    lastAnswer([
      { type: "assistant", content: [{ type: "text", text: "old" }] },
      { type: "user" },
      {
        type: "assistant",
        content: [
          { type: "reasoning" },
          { type: "text", text: "First." },
          { type: "tool" },
          { type: "text", text: "Then this." },
        ],
      },
      { type: "assistant", content: [{ type: "tool" }] },
    ]),
  ).toBe("First.\n\nThen this.")
})

test("a maker's sound becomes float samples, also when a piece ends inside a sample", async () => {
  const bytes = s16(16384, -32768, 0)
  const asked: string[] = []
  const chunks = await Array.fromAsync(
    sound({
      pieces: ["One.", "Two."],
      speed: 1,
      speak: async function* (text) {
        asked.push(text)
        yield { type: "speech.start", format: "pcm", sampleRate: 22_050 }
        yield { type: "speech.audio.delta", audio: Buffer.from(bytes.slice(0, 3)).toString("base64") }
        yield { type: "speech.audio.delta", audio: Buffer.from(bytes.slice(3)).toString("base64") }
        yield { type: "speech.audio.done" }
      },
    }),
  )

  expect(asked).toEqual(["One.", "Two."])
  expect(chunks.every((chunk) => chunk.format === "pcm" && chunk.sampleRate === 22_050)).toBe(true)
  const heard = chunks.flatMap((chunk) => [
    ...new Float32Array(chunk.bytes.buffer, chunk.bytes.byteOffset, chunk.bytes.byteLength / 4),
  ])
  expect(heard).toEqual([0.5, -1, 0, 0.5, -1, 0])
})

test("faster speech is shorter", async () => {
  const wave = s16(...Array.from({ length: 24_000 }, (_, index) => Math.round(Math.sin(index / 8) * 10_000)))
  const length = async (speed: number) =>
    (
      await Array.fromAsync(
        sound({
          pieces: ["One."],
          speed,
          speak: async function* () {
            yield { type: "speech.start", format: "pcm", sampleRate: 24_000 }
            yield { type: "speech.audio.delta", audio: Buffer.from(wave).toString("base64") }
            yield { type: "speech.audio.done" }
          },
        }),
      )
    ).reduce((sum, chunk) => sum + chunk.bytes.byteLength / 4, 0)

  const normal = await length(1)
  const double = await length(2)
  expect(normal).toBe(24_000)
  expect(double).toBeLessThan(normal * 0.6)
  expect(double).toBeGreaterThan(normal * 0.4)
})

test("a voice that breaks off or refuses says why", async () => {
  const run = (events: readonly { type: string; format?: string; message?: string }[]) =>
    Array.fromAsync(
      sound({
        pieces: ["One."],
        speed: 1,
        speak: async function* () {
          yield* events
        },
      }),
    )

  await expect(run([{ type: "speech.start", format: "pcm" }])).rejects.toThrow("broke off")
  await expect(run([{ type: "error", message: "The key was refused." }])).rejects.toThrow("The key was refused.")
})
