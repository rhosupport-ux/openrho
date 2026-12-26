import { describe, expect, test } from "bun:test"
import {
  EVERY_MS,
  holders,
  holdsBack,
  initial,
  isLow,
  isOver,
  line,
  news,
  nextReadAt,
  notice,
  reads,
  transition,
  type MemoryLowState,
  type Reading,
} from "./memory-low"

const GIGABYTE = 1024 * 1024 * 1024

const TOTAL = 16 * GIGABYTE

/** A reading at `at` seconds after the first, with this much left of a 16 GB computer. */
const reading = (at: number, available: number, working = 3): Reading => ({
  at: at * 1_000,
  total: TOTAL,
  available: available * GIGABYTE,
  working,
})

const run = (readings: readonly Reading[], state: MemoryLowState = initial) =>
  readings.reduce((now, reading) => transition(now, { type: "read", reading }), state)

describe("the line under which memory is low", () => {
  test("a tenth of the memory or 1.5 GB, whichever is larger", () => {
    expect(line(16 * GIGABYTE)).toBeCloseTo(1.6 * GIGABYTE)
    expect(line(64 * GIGABYTE)).toBeCloseTo(6.4 * GIGABYTE)
    expect(line(8 * GIGABYTE)).toBeCloseTo(1.5 * GIGABYTE)
  })

  test("never more than a quarter of a small computer", () => {
    expect(line(4 * GIGABYTE)).toBeCloseTo(1 * GIGABYTE)
    expect(line(2 * GIGABYTE)).toBeCloseTo(0.5 * GIGABYTE)
  })

  test("being over the line is not the same as being clearly better", () => {
    const total = 16 * GIGABYTE
    const under = line(total) - GIGABYTE
    expect(isLow(total, under)).toBe(true)
    expect(isOver(total, under)).toBe(false)

    const justOver = line(total) + GIGABYTE / 2
    expect(isLow(total, justOver)).toBe(false)
    // Half a gigabyte is not five points of 16 GB: the card does not go away for it.
    expect(isOver(total, justOver)).toBe(false)

    expect(isOver(total, line(total) + GIGABYTE)).toBe(true)
  })
})

describe("when the card is shown", () => {
  test("only after memory stayed low for 30 seconds", () => {
    const quiet = run([reading(0, 1)])
    expect(quiet.status).toBe("quiet")

    expect(run([reading(29, 1)], quiet).status).toBe("quiet")
    expect(run([reading(30, 1)], quiet).status).toBe("low")
  })

  test("one reading over the line starts the 30 seconds again, so nothing flickers", () => {
    const started = run([reading(0, 1), reading(10, 1)])
    const freed = run([reading(20, 8)], started)
    expect(freed).toEqual({ status: "quiet" })

    const again = run([reading(21, 1)], freed)
    expect(again).toEqual({ status: "quiet", lowSince: 21_000 })
    expect(run([reading(50, 1)], again).status).toBe("quiet")
    expect(run([reading(51, 1)], again).status).toBe("low")
  })

  test("it goes away only after being clearly better for a minute", () => {
    const low = run([reading(0, 1), reading(30, 1)])
    expect(low.status).toBe("low")

    const better = line(TOTAL) + 1.1 * GIGABYTE
    // Merely over the line, or better for less than a minute, leaves the card standing.
    expect(run([reading(31, 1.7)], low)).toBe(low)
    const over = run([reading(32, better)], low)
    expect(over.status).toBe("low")
    expect(run([reading(91, better)], over).status).toBe("low")
    expect(run([reading(92, better)], over)).toEqual(initial)
  })

  test("closing it keeps it away for that low time, and the next low time is shown again", () => {
    const low = run([reading(0, 1), reading(30, 1)])
    expect(notice(low, 3)).toBe(true)

    const closed = transition(low, { type: "closed" })
    expect(notice(closed, 3)).toBe(false)
    // Still low: the card does not come back by itself.
    const still = run([reading(60, 1)], closed)
    expect(still.status).toBe("low")
    expect(notice(still, 3)).toBe(false)

    // Memory is back for a minute, then low again for 30 seconds: that is a new low time, and it is told.
    const back = run([reading(100, 8), reading(161, 8)], still)
    expect(back).toEqual(initial)
    const next = run([reading(162, 1), reading(192, 1)], back)
    expect(next.status).toBe("low")
    expect(notice(next, 3)).toBe(true)
  })

  test("only while at least one chat works", () => {
    const low = run([reading(0, 1), reading(30, 1, 0)])
    expect(low.status).toBe("low")
    expect(notice(low, 0)).toBe(false)
    expect(notice(low, 1)).toBe(true)
  })
})

describe("when the card looks", () => {
  test("not while the window is hidden and nothing runs", () => {
    expect(reads({ hidden: true, working: 0 })).toBe(false)
    expect(reads({ hidden: true, working: 2 })).toBe(true)
    expect(reads({ hidden: false, working: 0 })).toBe(true)
  })

  test("never sooner than ten seconds after the last look", () => {
    expect(nextReadAt(0)).toBe(EVERY_MS)
    expect(nextReadAt(1_000)).toBe(11_000)
  })
})

describe("what the engine did about it", () => {
  test("is said once, and only while it is news", () => {
    expect(news(undefined, 0, 1_000)).toBe(false)
    expect(news({ at: 1_000 }, 0, 11_000)).toBe(true)
    expect(news({ at: 1_000 }, 1_000, 11_000)).toBe(false)
    expect(news({ at: 1_000 }, 0, 100_000)).toBe(false)
  })

  test("names the two chats that hold the most, and none where this computer cannot tell", () => {
    const chat = (title: string | undefined, bytes: number) => ({ title, bytes })
    expect(holders([chat("a", 5), chat("b", 9), chat(undefined, 99), chat("c", 7)])).toEqual([
      { title: "b", bytes: 9 },
      { title: "c", bytes: 7 },
    ])
    expect(holders([chat("a", 0)])).toEqual([])
  })

  test("under a tenth and under 2 GB nothing starts by itself", () => {
    const gigabyte = 1024 ** 3
    expect(holdsBack(8 * gigabyte, 0.8 * gigabyte)).toBe(false)
    expect(holdsBack(8 * gigabyte, 0.7 * gigabyte)).toBe(true)
    expect(holdsBack(64 * gigabyte, 6 * gigabyte)).toBe(false)
    expect(holdsBack(64 * gigabyte, 1.9 * gigabyte)).toBe(true)
  })
})
