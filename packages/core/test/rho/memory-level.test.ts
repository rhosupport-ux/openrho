import { afterEach, describe, expect, test } from "bun:test"
import { Clock, Effect } from "effect"
import { TestClock } from "effect/testing"
import { MemoryLevel } from "@openrho/core/rho/memory-level"
import { it } from "../lib/effect"

const GB = 1024 ** 3
const MINUTE = 60_000
const left = (available: number, total = 16) => ({ total: total * GB, available: available * GB })

describe("how short memory is", () => {
  // Short under a fifth and under 4 GB, full under a tenth and under 2 GB.
  test.each([
    [8, 1.6, "enough"],
    [8, 1.5, "short"],
    [8, 0.8, "short"],
    [8, 0.7, "full"],
    [16, 8, "enough"],
    [16, 3.2, "enough"],
    [16, 3.1, "short"],
    [16, 1.6, "short"],
    [16, 1.5, "full"],
    [16, 0, "full"],
    [64, 6, "enough"],
    [64, 4, "enough"],
    [64, 3.9, "short"],
    [64, 2, "short"],
    [64, 1.9, "full"],
  ] as const)("of %s GB, %s GB left: %s", (total, available, level) => {
    expect(MemoryLevel.level(left(available, total))).toBe(level)
  })
})

describe("what goes, and in which order", () => {
  type Named = MemoryLevel.Candidate & { readonly name: string }
  const server = (name: string, unused: number, rest: Partial<Named> = {}): Named => ({
    name,
    kind: "server",
    unused: unused * MINUTE,
    needed: false,
    ...rest,
  })
  const folder = (name: string, unused: number, rest: Partial<Named> = {}): Named => ({
    ...server(name, unused, rest),
    kind: "folder",
  })

  test.each<[string, number, readonly Named[], readonly string[]]>([
    ["nothing while there is enough", 8, [server("a", 600), folder("b", 600)], []],
    [
      "servers before folders, the longest unused first",
      2,
      [folder("f1", 9), server("s1", 2), folder("f2", 50), server("s2", 40)],
      ["s2", "s1", "f2", "f1"],
    ],
    ["the same when almost nothing is left", 1, [folder("f1", 9), server("s1", 2)], ["s1", "f1"]],
    [
      "never what work, a terminal or a page needs",
      1,
      [server("s", 600, { needed: true }), folder("f", 600, { needed: true })],
      [],
    ],
    ["not what was just used", 1, [server("s", 0.5), folder("f", 4)], []],
    ["not a folder that was let go and opened again", 1, [folder("f", 30, { back: true })], []],
  ])("%s", (_what, available, items, names) => {
    expect(MemoryLevel.choose(left(available), items).map((item) => item.name)).toEqual([...names])
  })
})

describe("whether something new may start", () => {
  afterEach(() => MemoryLevel.note(undefined))
  const full = () => Effect.runPromise(MemoryLevel.full)

  test("yes without a reading, with room, and with a reading from long ago", async () => {
    expect(await full()).toBeUndefined()
    MemoryLevel.note({ ...left(2), at: Date.now() })
    expect(await full()).toBeUndefined()
    MemoryLevel.note({ ...left(1), at: Date.now() - 10 * MINUTE })
    expect(await full()).toBeUndefined()
    MemoryLevel.note({ ...left(1), at: Date.now() })
    expect(await full()).toMatchObject(left(1))
  })

  it.effect("a script's helper waits for room, and a quarter of an hour at most", () =>
    Effect.gen(function* () {
      const reading = Effect.map(Clock.currentTimeMillis, (at) => MemoryLevel.note({ ...left(1), at }))
      const minute = TestClock.adjust("1 minute").pipe(Effect.andThen(reading))
      yield* reading
      const first = yield* MemoryLevel.room.pipe(Effect.forkChild({ startImmediately: true }))
      yield* minute
      expect(first.pollUnsafe()).toBeUndefined()
      MemoryLevel.note(undefined)
      yield* TestClock.adjust("5 seconds")
      expect(first.pollUnsafe()).toBeDefined()

      yield* reading
      const second = yield* MemoryLevel.room.pipe(Effect.forkChild({ startImmediately: true }))
      for (let step = 0; step < 14; step++) yield* minute
      expect(second.pollUnsafe()).toBeUndefined()
      yield* minute
      expect(second.pollUnsafe()).toBeDefined()
    }),
  )
})
