import { afterEach, describe, expect, test } from "bun:test"
import { focusWindow, showWindow } from "../windows/focus"
import { captureOpenRhoWindow, captureSharedWindow, shareableWindows } from "../windows/capture"

const originalPlatform = process.platform

afterEach(() => {
  Object.defineProperty(process, "platform", { value: originalPlatform })
})

function fakeWindow(minimized: boolean, events: string[]) {
  return {
    isMinimized: () => minimized,
    restore: () => {
      events.push("win.restore")
    },
    show: () => {
      events.push("win.show")
    },
    focus: () => {
      events.push("win.focus")
    },
  }
}

test("Call Rho captures only the calling OpenRho web contents", async () => {
  let calls = 0
  const png = new Uint8Array([137, 80, 78, 71])

  const contents = {
    isDestroyed: () => false,
    capturePage: async () => {
      calls++

      return { toPNG: () => png }
    },
  }

  expect(await captureOpenRhoWindow(contents)).toEqual({ data: png, mime: "image/png" })
  expect(calls).toBe(1)
  contents.isDestroyed = () => true
  expect(await captureOpenRhoWindow(contents)).toBeUndefined()
  expect(calls).toBe(1)
})

describe("window show and focus handlers", () => {
  test.each([
    { minimized: false, expected: ["win.show"] },
    { minimized: true, expected: ["win.restore", "win.show"] },
  ])("showWindow with minimized=$minimized restores before showing", ({ minimized, expected }) => {
    const events: string[] = []
    showWindow(fakeWindow(minimized, events))
    expect(events).toEqual(expected)
    showWindow(null)
    expect(events).toEqual(expected)
  })

  test.each([
    { platform: "darwin" as const, minimized: false, expected: ["app.focus:steal", "win.focus"] },
    { platform: "darwin" as const, minimized: true, expected: ["win.restore", "app.focus:steal", "win.focus"] },
    { platform: "linux" as const, minimized: false, expected: ["win.focus"] },
    { platform: "linux" as const, minimized: true, expected: ["win.restore", "win.focus"] },
    { platform: "win32" as const, minimized: true, expected: ["win.restore", "win.focus"] },
  ])(
    "focusWindow on $platform with minimized=$minimized restores and activates the app before focusing",
    ({ platform, minimized, expected }) => {
      Object.defineProperty(process, "platform", { value: platform })
      const events: string[] = []

      const app = {
        focus: (options?: { steal: boolean }) => {
          events.push(options?.steal ? "app.focus:steal" : "app.focus")
        },
      }

      focusWindow(fakeWindow(minimized, events), app)
      expect(events).toEqual(expected)
      focusWindow(null, app)
      expect(events).toEqual(expected)
    },
  )
})

const source = (id: string, name: string, empty = false) => ({
  id,
  name,
  thumbnail: {
    isEmpty: () => empty,
    toPNG: () => new Uint8Array([1]),
    toJPEG: () => new Uint8Array([2]),
  },
})

test("only windows are offered to the talk, never a whole screen", async () => {
  const asked: string[][] = []

  const capturer = {
    getSources: async (options: { types: ("window" | "screen")[] }) => {
      asked.push(options.types)

      return [source("window:1", "Roof quote - Browser"), source("window:2", ""), source("window:3", "Hidden", true)]
    },
  }

  expect(await shareableWindows(capturer, "granted")).toEqual({
    allowed: true,
    windows: [{ id: "window:1", name: "Roof quote - Browser", thumbnail: new Uint8Array([1]) }],
  })
  expect(await captureSharedWindow(capturer, "window:1")).toEqual({
    data: new Uint8Array([2]),
    mime: "image/jpeg",
    name: "Roof quote - Browser",
  })
  expect(await captureSharedWindow(capturer, "window:9")).toBeNull()
  expect(await captureSharedWindow(capturer, "window:3")).toBeNull()
  expect(asked.every((types) => types.length === 1 && types[0] === "window")).toBe(true)
})

// macOS lists an app under Screen Recording only after it has tried once.
test("without the permission it says so, and still knocks once", async () => {
  let knocks = 0

  const capturer = {
    getSources: async (): Promise<never> => {
      knocks += 1
      throw new Error("Failed to get sources.")
    },
  }

  expect(await shareableWindows(capturer, "denied")).toEqual({ allowed: false, windows: [] })
  expect(knocks).toBe(1)
  expect(await shareableWindows(capturer, "granted")).toEqual({ allowed: true, windows: [] })
  expect(await captureSharedWindow(capturer, "window:1")).toBeNull()
})

// "This window" is the one in front of the person: never one of ours, which is in front only because they talk to it.
test("our own windows are not offered", async () => {
  const capturer = {
    getSources: async () => [source("window:1", "OpenRho"), source("window:2", "Roof quote - Browser")],
  }

  const found = await shareableWindows(capturer, "granted", ["window:1"])

  expect(found.windows.map((window) => window.name)).toEqual(["Roof quote - Browser"])
})
