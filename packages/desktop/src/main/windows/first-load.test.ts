import { afterEach, beforeEach, describe, expect, jest, test } from "bun:test"
import { createFirstLoadHold, RENDERER_CONNECT_SECONDS, rendererConnectSwitch } from "./first-load"

describe("a window's first load on a slow computer", () => {
  beforeEach(() => {
    jest.useFakeTimers()
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  const setup = () => {
    const reports: number[] = []

    return { reports, hold: createFirstLoadHold(() => reports.push(1)) }
  }

  test("the window's process waits longer than Chromium's 15 seconds for the main process", () => {
    expect(rendererConnectSwitch).toEqual(["ipc-connection-timeout", "120"])
  })

  test("without a page yet, not responding is not said", () => {
    const { reports, hold } = setup()
    hold.unresponsive("")
    jest.advanceTimersByTime(RENDERER_CONNECT_SECONDS * 1_000 - 1)
    hold.release()
    jest.advanceTimersByTime(RENDERER_CONNECT_SECONDS * 1_000)
    expect(reports).toEqual([])
  })

  test("with no page when the wait is over it is said, once", () => {
    const { reports, hold } = setup()
    hold.unresponsive("")
    jest.advanceTimersByTime(60_000)
    hold.unresponsive("")
    jest.advanceTimersByTime(60_000)
    expect(reports).toHaveLength(1)
    jest.advanceTimersByTime(600_000)
    expect(reports).toHaveLength(1)
  })

  test("a loaded page that hangs is reported at once", () => {
    const { reports, hold } = setup()
    hold.unresponsive("rho://app/index.html")
    expect(reports).toHaveLength(1)
  })
})
