import { describe, expect, test } from "bun:test"
import { earGate, hitAllowed, HIT_PAUSE_MS, type EarGate, lockedNow } from "./ear"

const open: EarGate = { enabled: true, talking: false, dictating: false, locked: false, reading: false }

describe("when the ear is open", () => {
  test("the switch is first: off means off, with nothing to explain", () => {
    expect(earGate({ ...open, enabled: false })).toEqual({ open: false })
  })

  test("a live talk, dictation, a locked computer and a reading each close it, and say which", () => {
    expect(earGate(open)).toEqual({ open: true })
    expect(earGate({ ...open, talking: true })).toEqual({ open: false, reason: "talking" })
    expect(earGate({ ...open, dictating: true })).toEqual({ open: false, reason: "dictating" })
    expect(earGate({ ...open, locked: true })).toEqual({ open: false, reason: "locked" })
    expect(earGate({ ...open, reading: true })).toEqual({ open: false, reason: "reading" })
  })

  test("a locked computer is said first, then a talk, then dictation, then a reading", () => {
    expect(earGate({ ...open, locked: true, talking: true, dictating: true, reading: true })).toEqual({
      open: false,
      reason: "locked",
    })
    expect(earGate({ ...open, talking: true, dictating: true, reading: true })).toEqual({
      open: false,
      reason: "talking",
    })
    expect(earGate({ ...open, dictating: true, reading: true })).toEqual({ open: false, reason: "dictating" })
    expect(earGate({ ...open, reading: true })).toEqual({ open: false, reason: "reading" })
  })
})

describe("once per call", () => {
  test("the first hit opens a talk and the next three seconds are quiet", () => {
    expect(hitAllowed(undefined, 1_000)).toBe(true)
    expect(hitAllowed(1_000, 1_000 + HIT_PAUSE_MS - 1)).toBe(false)
    expect(hitAllowed(1_000, 1_000 + HIT_PAUSE_MS)).toBe(true)
    expect(hitAllowed(1_000, 1_000 + HIT_PAUSE_MS + 5_000)).toBe(true)
  })
})

test("the lock is asked for with a threshold Electron takes", () => {
  // Electron throws "Invalid idle threshold, must be greater than 0", and the voice's handlers never come up.
  const monitor = (state: string) => ({
    getSystemIdleState(threshold: number) {
      if (threshold <= 0) throw new TypeError("Invalid idle threshold, must be greater than 0")

      return state
    },
  })

  expect(lockedNow(monitor("locked"))).toBe(true)
  expect(lockedNow(monitor("idle"))).toBe(false)
})
