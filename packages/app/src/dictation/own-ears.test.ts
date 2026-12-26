import { expect, test } from "bun:test"
import type { DictationPlatform } from "@/runtime/platform/dictation"
import { wav, withOwnEars } from "./own-ears"

const desktop = {
  state: async () => ({
    source: "local",
    hostedReady: false,
    credit: "",
    local: { state: "needs_download", bytes: 1 },
  }),
  start: async () => 3,
  next: async () => undefined,
} as unknown as DictationPlatform

const loud = () => new Uint8Array(new Int16Array(160).fill(9000).buffer)

const quiet = () => new Uint8Array(320)

test("what was said is sent as one recording once the person has finished", async () => {
  const asked: { maker: string; model: string; size: number }[] = []

  const ears = withOwnEars(desktop, {
    ears: () => ({ maker: "openrouter", model: "stt" }),
    write: () => async (input) => {
      asked.push({ maker: input.maker, model: input.model, size: (input.payload as Uint8Array).length })

      return { text: "Which platform?" }
    },
    failed: String,
  })

  expect((await ears.state()).local.state).toBe("ready")
  const id = await ears.start()
  await ears.hear(id, quiet())
  await ears.hear(id, loud())
  await ears.hear(id, loud())
  // Only that somebody speaks is known until then.
  expect(await ears.next(id)).toEqual({ type: "words", settled: "", live: "" })
  await ears.finish(id)
  expect(await ears.next(id)).toEqual({ type: "done", text: "Which platform?" })
  expect(await ears.next(id)).toBeUndefined()
  expect(asked).toEqual([{ maker: "openrouter", model: "stt", size: 44 + 960 }])
})

test("a refusal is told in the maker's words, and cancelling ends the wait", async () => {
  const ears = withOwnEars(desktop, {
    ears: () => ({ maker: "openai", model: "stt" }),
    write: () => () => Promise.reject(new Error("OpenAI does not accept the key on this computer.")),
    failed: (error) => (error as Error).message,
  })

  const id = await ears.start()
  await ears.finish(id)
  expect(await ears.next(id)).toEqual({ type: "error", message: "OpenAI does not accept the key on this computer." })

  const other = await ears.start()
  const waiting = ears.next(other)
  await ears.cancel(other)
  expect(await waiting).toBeUndefined()
})

test("without a choice the desktop listens", async () => {
  const ears = withOwnEars(desktop, { ears: () => undefined, write: () => undefined, failed: String })
  expect([await ears.start(), (await ears.state()).source]).toEqual([3, "local"])
})

test("how a turn ends reaches the desktop", async () => {
  const asked: unknown[] = []

  const ears = withOwnEars(
    { ...desktop, start: async (turn) => (asked.push(turn), 3) },
    { ears: () => undefined, write: () => undefined, failed: String },
  )

  const turn = { threshold: 0.6, pauseMs: 700, interruptMs: 250 }
  await ears.start(turn)
  expect(asked).toEqual([turn])
})

test("the recording is a WAV of 16-bit mono at 16 kHz", () => {
  const file = wav([Uint8Array.from([1, 2]), Uint8Array.from([3, 4])])
  const view = new DataView(file.buffer)
  expect([
    view.getUint32(4, true),
    view.getUint16(22, true),
    view.getUint32(24, true),
    view.getUint32(40, true),
  ]).toEqual([40, 1, 16_000, 4])
  expect([...file.slice(44)]).toEqual([1, 2, 3, 4])
})
