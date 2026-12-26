import { expect, test } from "bun:test"
import { compareWorking, mayWait, workingSince } from "./inbox-working"

test("uses the current run's start", () => {
  expect(workingSince({ time: { busy: 20 } })).toBe(20)
  expect(workingSince({ time: { busy: 20, idle: 10 } })).toBe(20)
})

test("has no start while only an earlier run's start is known", () => {
  expect(workingSince({ time: { busy: 10, idle: 20 } })).toBeUndefined()
  expect(workingSince({ time: { idle: 20 } })).toBeUndefined()
  expect(workingSince({ time: {} })).toBeUndefined()
})

test("orders by run start, then puts runs with no known start last", () => {
  const entry = (key: string, time: { busy?: number; idle?: number }) => ({ key, session: { time } })

  const sorted = [
    entry("d", {}),
    entry("b", { busy: 30 }),
    entry("c", { busy: 5, idle: 10 }),
    entry("a", { busy: 20, idle: 10 }),
  ].toSorted(compareWorking)

  expect(sorted.map((item) => item.key)).toEqual(["a", "b", "c", "d"])
})

// The engine lists a chat as "works" while its command goes on in the background, and leaves an open question out of
// that list, so the app must go and read what such a chat waits for.
test("a chat whose command or helper goes on in the background may wait for a person", () => {
  const time = { busy: 10, idle: 20 }
  expect(mayWait({ time })).toBe(false)
  expect(mayWait({ time, state: { name: "works" } })).toBe(true)
  expect(mayWait({ time, state: { name: "sleeps", reason: "agent" } })).toBe(true)
  expect(mayWait({ time, state: { name: "sleeps", reason: "timer" } })).toBe(false)
  expect(mayWait({ time: { busy: 30, idle: 20 } })).toBe(true)
})
