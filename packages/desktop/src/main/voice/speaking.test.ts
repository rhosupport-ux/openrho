import { describe, expect, test } from "bun:test"
import type { Agent } from "@openrho/schema/agent"
import { createSpeaking } from "./speaking"

function host(fail?: string) {
  return {
    async *speak(_text: string) {
      yield { samples: new Float32Array([0, 0.5, -2, 2]), sampleRate: 24000 }

      if (fail) throw new Error(fail)
    },
    stop() {},
  }
}

describe("desktop speaking", () => {
  test("sends clamped 16-bit audio, then done", async () => {
    const voice = host()
    const speaking = createSpeaking({ make: () => voice, current: () => voice })
    const id = speaking.start("hi")
    const first = await speaking.next(id)
    expect(first.sampleRate).toBe(24000)
    expect([...new Int16Array(first.samples!.buffer)]).toEqual([0, 16384, -32768, 32767])
    expect(await speaking.next(id)).toEqual({ done: true })
  })

  test("passes a voice chosen for one reading", async () => {
    const seen: (Agent.Voice | undefined)[] = []

    const voice = {
      async *speak(_text: string, choice: Agent.Voice | undefined) {
        seen.push(choice)
        yield { samples: new Float32Array([0]), sampleRate: 24000 }
      },
      stop() {},
    }

    const speaking = createSpeaking({ make: () => voice, current: () => voice })
    const id = speaking.start("hi", { engine: "pocket", name: "michael" })
    await speaking.next(id)
    expect(seen).toEqual([{ engine: "pocket", name: "michael" }])
  })

  test("a stopped or replaced reading gives nothing more", async () => {
    const voice = host()
    const speaking = createSpeaking({ make: () => voice, current: () => voice })
    const old = speaking.start("one")
    const id = speaking.start("two")
    expect(await speaking.next(old)).toEqual({ done: true })
    speaking.stop()
    expect(await speaking.next(id)).toEqual({ done: true })
  })

  test("stopping closes the voice's own reading, so it makes nothing more", async () => {
    let closed = false
    let release = () => {}

    const voice = {
      async *speak() {
        try {
          yield { samples: new Float32Array([0]), sampleRate: 24000 }
          await new Promise<void>((resolve) => (release = resolve))
          yield { samples: new Float32Array([0]), sampleRate: 24000 }
        } finally {
          closed = true
        }
      },
      stop() {
        release()
      },
    }

    const speaking = createSpeaking({ make: () => voice, current: () => voice })
    const id = speaking.start("hi")
    await speaking.next(id)
    const pending = speaking.next(id)

    speaking.stop()
    release()

    expect(await pending).toEqual({ done: true })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(closed).toBe(true)
  })

  test("a stopped reading's late error is not reported", async () => {
    let fail = (_: Error) => {}

    const voice = {
      async *speak() {
        yield { samples: new Float32Array([0]), sampleRate: 24000 }
        await new Promise<void>((_, reject) => (fail = reject))
        yield { samples: new Float32Array([0]), sampleRate: 24000 }
      },
      stop() {
        fail(new Error("engine died after stop"))
      },
    }

    const speaking = createSpeaking({ make: () => voice, current: () => voice })
    const id = speaking.start("hi")
    await speaking.next(id)
    const pending = speaking.next(id)

    speaking.stop()

    expect(await pending).toEqual({ done: true })
  })

  test("a failure while reading, or a host that cannot start, comes back as words", async () => {
    const voice = host("engine died")
    const speaking = createSpeaking({ make: () => voice, current: () => voice })
    const id = speaking.start("hi")
    await speaking.next(id)
    expect(await speaking.next(id)).toEqual({ done: true, error: "engine died" })

    const broken = createSpeaking({
      make: () => {
        throw new Error("bad voice config")
      },
      current: () => undefined,
    })

    expect(await broken.next(broken.start("hi"))).toEqual({ done: true, error: "bad voice config" })
  })

  test("every reading is in the log: its start and how it went, never its words", async () => {
    const lines: [string, Record<string, string | number>][] = []
    const voice = { ...host("engine died"), describe: () => ({ output: "local", state: "speaking" }) }
    const speaking = createSpeaking({ make: () => voice, current: () => voice }, (line, data) => lines.push([line, data]))
    const failed = speaking.start("my secret words")
    await speaking.next(failed)
    await speaking.next(failed)
    speaking.start("never pulled")
    speaking.stop()
    speaking.stop()
    expect(lines.filter(([line]) => line === "reading aloud started").map(([, data]) => data.characters)).toEqual([15])
    const went = lines.filter(([line]) => line !== "reading aloud started")
    expect(went.map(([line, data]) => [line, data.characters, data.firstPieceMs === "none", data.reason, data.output])).toEqual([
      ["reading aloud failed", 15, false, "engine died", "local"],
      ["reading aloud stopped", 12, true, undefined, "local"],
    ])
    expect(JSON.stringify(lines)).not.toContain("secret")
  })
})
