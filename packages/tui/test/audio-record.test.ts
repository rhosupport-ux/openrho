import { afterEach, beforeEach, expect, spyOn, test } from "bun:test"
import { Audio } from "@opentui/core"
import { existsSync } from "node:fs"
import { chmod, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { dispose, record } from "../src/audio"

const server = process.env.PULSE_SERVER

// The microphone here is a stand-in, so the computer that runs these tests needs no sound of its own.
beforeEach(() => {
  process.env.PULSE_SERVER = "stand-in"
})

afterEach(() => {
  dispose()
  if (server === undefined) delete process.env.PULSE_SERVER
  else process.env.PULSE_SERVER = server
})

// The recorder as `@opentui/core` behaves: `stop()` returns at once, the file appears later, then `closed` resolves.
function microphone(
  options: { lost?: boolean; manual?: boolean; writtenAtOpen?: boolean; refused?: boolean; dropFrames?: boolean } = {},
) {
  const made: { file?: string } = {}
  const listened: string[] = []
  // A real device is opened before it delivers anything; `manual` keeps the first frame back until `frame()`.
  const stats = { framesReceived: options.manual ? 0n : 1n }
  const opened = Promise.withResolvers<void>()
  dispose()
  const create = spyOn(Audio, "create").mockReturnValue({
    on: () => {},
    dispose: () => {},
    listCaptureDevices: () => [{ name: "mic" }],
    recordToFile: async (file: string) => {
      const done = Promise.withResolvers<void>()
      made.file = file
      if (options.writtenAtOpen) await writeFile(file, new Uint8Array([82, 73, 70, 70]))
      if (options.refused) {
        await writeFile(file, new Uint8Array([82, 73, 70, 70]))
        await chmod(path.dirname(file), 0o500)
        throw new Error("the microphone refused to open")
      }
      const recorder = {
        state: "recording",
        closed: done.promise,
        on: (event: string) => void listened.push(event),
        // What the real recorder does when the capture reports dropped frames: getStats() fails it.
        getStats: () => {
          if (options.dropFrames) recorder.state = "errored"
          return { framesReceived: stats.framesReceived, state: recorder.state }
        },
        stop: () =>
          void setTimeout(async () => {
            if (!options.lost && !options.writtenAtOpen) await writeFile(file, new Uint8Array([82, 73, 70, 70]))
            recorder.state = options.lost ? "errored" : "stopped"
            done.resolve()
          }, 20),
      }

      opened.resolve()
      return recorder
    },
  } as never)

  return {
    made,
    listened,
    stats,
    options: () => create.mock.calls.map(([value]) => value),
    opened: opened.promise,
    frame: () => (stats.framesReceived = 1n),
    restore: () => create.mockRestore(),
  }
}

test("stopping waits for the recording to be written, hands it back and leaves nothing on the disk", async () => {
  const mic = microphone()
  const stop = await record()

  expect(await stop!()).toEqual(new Uint8Array([82, 73, 70, 70]))
  expect(existsSync(path.dirname(mic.made.file!))).toBe(false)
  expect(mic.listened).toContain("error")
  mic.restore()
})

test("the microphone records at 16 kHz, so a long dictation stays under the door's limit", async () => {
  const mic = microphone()
  try {
    const stop = await record()
    expect(mic.options()).toEqual([{ autoStart: false, sampleRate: 16_000 }])
    await stop!()
  } finally {
    mic.restore()
  }
})

test("a recording that reaches its limit stops by itself, and the words are still there", async () => {
  const mic = microphone()
  try {
    const reached = Promise.withResolvers<void>()
    const stop = await record({ limit: 100, onLimit: () => reached.resolve() })
    await reached.promise
    expect(await stop!()).toEqual(new Uint8Array([82, 73, 70, 70]))
  } finally {
    mic.restore()
  }
})

test("a recorder that failed while opening is not reported as listening", async () => {
  const mic = microphone({ dropFrames: true })
  try {
    const stop = await record()
    expect(stop).toBeUndefined()
    expect(existsSync(path.dirname(mic.made.file!))).toBe(false)
  } finally {
    mic.restore()
  }
})

test("a recording that was lost says so in plain words", async () => {
  const mic = microphone({ lost: true })
  const stop = await record()

  await expect(stop!()).rejects.toThrow("The recording was lost. Check the microphone and try again.")
  expect(existsSync(path.dirname(mic.made.file!))).toBe(false)
  mic.restore()
})

test("the first frame is there before the person is told it is listening", async () => {
  const mic = microphone({ manual: true })
  try {
    let returned = false
    const pending = record().then((stop) => {
      returned = true
      return stop
    })
    await mic.opened
    // The device is open but has delivered nothing yet. "Listening" is said when `record` returns, so it must not have
    // returned: a person who speaks on cue lost the first words otherwise.
    await Bun.sleep(0)
    expect(returned).toBe(false)

    mic.frame()
    const stop = await pending
    expect(mic.stats.framesReceived).toBeGreaterThan(0n)
    expect(await stop!()).toEqual(new Uint8Array([82, 73, 70, 70]))
  } finally {
    mic.restore()
  }
})

test.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
  "a recording that was read is handed back when its temp folder cannot be removed",
  async () => {
    const mic = microphone({ writtenAtOpen: true })
    try {
      const stop = await record()
      const folder = path.dirname(mic.made.file!)
      // A temp folder that cannot be emptied (a read-only one, or an indexer holding the file) used to replace the
      // words that were already read with its own error.
      await chmod(folder, 0o500)
      try {
        expect(await stop!()).toEqual(new Uint8Array([82, 73, 70, 70]))
      } finally {
        await chmod(folder, 0o700)
      }
      expect(existsSync(folder)).toBe(true)
    } finally {
      await rm(path.dirname(mic.made.file!), { recursive: true, force: true }).catch(() => {})
      mic.restore()
    }
  },
)

test.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
  "a microphone that refuses to open reads as none, even when its temp folder cannot be emptied",
  async () => {
    const mic = microphone({ refused: true })
    try {
      expect(await record()).toBeUndefined()
    } finally {
      await chmod(path.dirname(mic.made.file!), 0o700)
      await rm(path.dirname(mic.made.file!), { recursive: true, force: true })
      mic.restore()
    }
  },
)
