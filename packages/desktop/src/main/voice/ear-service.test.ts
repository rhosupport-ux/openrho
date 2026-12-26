import { describe, expect, setSystemTime, test } from "bun:test"
import { createHash } from "node:crypto"
import { EventEmitter } from "node:events"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { loadKwsConfig, type EngineProcess } from "@openrho/voice-kit"
import type { EarState } from "@openrho/app/ear-platform"
import { watchPower } from "./ear"
import { createEarService } from "./ear-service"

const TOKENS = "▁HE 1\nY 2\n▁ 3\nR 4\nHO 5\nROW 6\n▁RO 7\nE 8\n"

const until = async (check: () => boolean) => {
  if (check()) return
  await Bun.sleep(2)

  return until(check)
}

type EngineMessage = Parameters<EngineProcess["onMessage"]>[0]

function engine() {
  const sent: any[] = []
  const exits: (() => void)[] = []
  const listeners: ((message: EngineMessage) => void)[] = []

  const process: EngineProcess = {
    pid: 1,
    post: (message) => {
      sent.push(message)

      // SAFETY: the test's own messages are the engine's message shapes.
      // A real child says ready once its model is loaded; this one does it at the next turn.
      if ((message as { type?: string }).type === "load")
        queueMicrotask(() => listeners.forEach((listener) => listener({ type: "ready" })))
    },
    onMessage: (listener) => void listeners.push(listener),
    onExit: (listener) => void exits.push(() => listener(1, "")),
    kill: () => exits.forEach((exit) => exit()),
  }

  return {
    process,
    sent,
    say: (message: EngineMessage) => listeners.forEach((listener) => listener(message)),
    exit: () => exits.forEach((exit) => exit()),
  }
}

function service() {
  const config = structuredClone(loadKwsConfig())
  const body = TOKENS
  Object.values(config.model.files).forEach((file) => {
    file.bytes = Buffer.byteLength(body)
    file.sha256 = createHash("sha256").update(body).digest("hex")
  })
  const fake = engine()
  const states: EarState[] = []
  let heard = 0

  const fetchBody: typeof fetch = async () => new Response(body)

  const ear = createEarService({
    config,
    dir: mkdtempSync(join(tmpdir(), "ear-")),
    engine: () => fake.process,
    onHeard: () => void heard++,
    onChange: (state) => states.push(state),
    fetch: fetchBody,
  })

  return { ...fake, ear, states, heard: () => heard }
}

const listening = async (run: ReturnType<typeof service>) => {
  run.ear.setEnabled(true)
  await until(() => run.ear.state().status.state === "listening")
}

describe("the ear in the desktop app", () => {
  test("the switch fetches once, loads, and listens", async () => {
    const run = service()
    expect(run.ear.state()).toMatchObject({ enabled: false, status: { state: "off" } })
    await listening(run)
    expect(run.ear.state()).toMatchObject({ enabled: true, status: { state: "listening" } })
    expect(run.sent[0]).toMatchObject({ type: "load" })
    expect(run.sent.at(-1)).toEqual({ type: "start", id: 1 })
    run.ear.close()
  })

  test("a talk, dictation and the lock each close it and it comes back when they end", async () => {
    const run = service()
    await listening(run)

    run.ear.setTalking(true)
    expect(run.ear.state().status).toEqual({ state: "paused", reason: "talking" })
    expect(run.sent.at(-1)).toMatchObject({ type: "stop" })
    run.ear.setTalking(false)
    await until(() => run.ear.state().status.state === "listening")

    run.ear.setDictating(true)
    run.ear.setLocked(true)
    expect(run.ear.state().status).toEqual({ state: "paused", reason: "locked" })
    run.ear.setLocked(false)
    expect(run.ear.state().status).toEqual({ state: "paused", reason: "dictating" })
    run.ear.setDictating(false)
    await until(() => run.ear.state().status.state === "listening")
    run.ear.close()
  })

  test("a computer that wakes up locked keeps it closed until the screen is unlocked", async () => {
    const run = service()
    const power = new EventEmitter()
    const stop = watchPower(power, run.ear)
    await listening(run)

    power.emit("lock-screen")
    power.emit("suspend")
    power.emit("resume")
    expect(run.ear.state().status).toEqual({ state: "paused", reason: "locked" })
    power.emit("unlock-screen")
    await until(() => run.ear.state().status.state === "listening")

    // Asleep without a lock: awake is enough.
    power.emit("suspend")
    expect(run.ear.state().status).toEqual({ state: "paused", reason: "locked" })
    power.emit("resume")
    await until(() => run.ear.state().status.state === "listening")

    stop()
    expect(power.eventNames()).toEqual([])
    run.ear.close()
  })

  test("a reading closes it, and it waits a moment after the sound ends", async () => {
    const run = service()
    await listening(run)
    run.ear.setReading(true)
    expect(run.ear.state().status).toEqual({ state: "paused", reason: "reading" })
    run.ear.setReading(false)
    expect(run.ear.state().status).toEqual({ state: "paused", reason: "reading" })
    await Bun.sleep(650)
    await until(() => run.ear.state().status.state === "listening")
    run.ear.close()
  })

  test("each window holds the ear with its own talk, dictation or reading, and lets go when it goes away", async () => {
    const run = service()
    await listening(run)

    run.ear.setTalking(true, 1)
    run.ear.setTalking(true, 2)
    run.ear.setTalking(false, 2)
    expect(run.ear.state().status).toEqual({ state: "paused", reason: "talking" })

    run.ear.setDictating(true, 3)
    run.ear.setTalking(false, 1)
    expect(run.ear.state().status).toEqual({ state: "paused", reason: "dictating" })

    // The window with the dictation closes without saying it ended, while another one reads.
    run.ear.setReading(true, 1)
    run.ear.forget(3)
    // The dictation is gone, but the reading's sound is still leaving the speaker.
    expect(run.ear.state().status).toEqual({ state: "paused", reason: "reading" })
    run.ear.forget(1)
    await Bun.sleep(650)
    await until(() => run.ear.state().status.state === "listening")
    run.ear.close()
  })

  test("one hit per three seconds, and a failed start puts the switch back", async () => {
    const run = service()
    await listening(run)
    const first = Date.now()
    setSystemTime(new Date(first))
    run.say({ type: "heard", id: 1, keyword: "HEY_ROW" })
    expect(run.heard()).toBe(1)
    setSystemTime(new Date(first + 1_000))
    run.say({ type: "heard", id: 1, keyword: "HEY_ROW" })
    expect(run.heard()).toBe(1)
    setSystemTime(new Date(first + 3_000))
    run.say({ type: "heard", id: 1, keyword: "HEY_ROW" })
    expect(run.heard()).toBe(2)
    setSystemTime()

    run.ear.fail("microphone")
    expect(run.ear.state()).toMatchObject({ enabled: false, status: { state: "error", reason: "microphone" } })
    run.ear.close()
  })
})
