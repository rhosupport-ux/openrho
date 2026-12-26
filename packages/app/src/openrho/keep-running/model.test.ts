import { expect, test } from "bun:test"
import { busyKey, computerKey, dockOf, hiddenCopy, onTheWay, percent, placeOf, type Moved, toLookAt } from "./model"

const machine = { id: "22222222-2222-4222-8222-222222222222", name: "My server" }
const moved = (more: Partial<Moved>): Moved => ({
  sessionID: "ses_a" as Moved["sessionID"],
  step: "home",
  machine,
  ...more,
})

test("a chat is in one place, and nobody runs it only when it left here without an answer from there", () => {
  expect(placeOf(undefined)).toBe("here")
  expect(placeOf(moved({}))).toBe("here")
  expect(placeOf(moved({ want: "go" }))).toBe("going")
  expect(placeOf(moved({ step: "held", want: "go", error: "cut" }))).toBe("going")
  expect(placeOf(moved({ step: "handed", want: "go" }))).toBe("going")
  expect(placeOf(moved({ step: "handed", want: "go", error: "cut" }))).toBe("nobody")
  expect(placeOf(moved({ step: "there" }))).toBe("there")
  // The server cannot be reached to bring it back: it works on there.
  expect(placeOf(moved({ step: "there", want: "back", error: "cut" }))).toBe("coming")
  expect(placeOf(moved({ step: "returning", want: "back" }))).toBe("coming")
  expect(placeOf(moved({ step: "returning", want: "back", error: "cut" }))).toBe("nobody")
  // The engine gave up halfway: nothing asks any more, with or without words for why.
  expect(placeOf(moved({ step: "returning", error: "deleted there", stopped: true }))).toBe("nobody")
  expect(placeOf(moved({ step: "handed", stopped: true }))).toBe("nobody")
  expect(onTheWay(moved({ step: "there" }))).toBe(false)
  expect(onTheWay(moved({ step: "returning" }))).toBe(true)
})

test("of the two copies the one that works is listed, and never none", () => {
  const here = { server: "local", session: { id: "ses_a" } }
  const there = { server: `computers:${machine.id}`, session: { id: "ses_a" } }
  const other = { server: "local", session: { id: "ses_b" } }
  const shown = (rows: (typeof here)[], move: Moved) => rows.filter((row) => !hiddenCopy(rows, [move])(row))
  expect(shown([here, there, other], moved({ step: "there" }))).toEqual([there, other])
  // The server is off, or its chats are not read yet.
  expect(shown([here, other], moved({ step: "there" }))).toEqual([here, other])
  expect(shown([here, there, other], moved({ step: "home" }))).toEqual([here, other])
  expect(shown([here, there], moved({ step: "returning" }))).toEqual([here])
})

test("the bar never says more than what arrived", () => {
  expect(percent(undefined)).toBeUndefined()
  expect(percent({ done: 0, all: 0 })).toBeUndefined()
  expect(percent({ done: 999, all: 1000 })).toBe(99)
  expect(busyKey("timer")).toBe("openrho.keep.busy.timer")
  expect(busyKey("something new")).toBe("openrho.keep.busy.working")
})

test("a person is only asked to look when something needs their eyes", () => {
  const came = {
    beside: [],
    refused: [],
    unfit: [],
    branches: [],
    removed: [],
    replaced: 3,
    kept: "/home/ann/kept",
    stayed: [],
    paused: [],
  }

  expect(toLookAt(undefined)).toBe(false)
  expect(toLookAt(came)).toBe(false)
  expect(toLookAt({ ...came, paused: ["News"] })).toBe(true)
  expect(toLookAt({ ...came, removed: ["old.csv"] })).toBe(true)
  expect(toLookAt({ ...came, lost: "Nothing was fetched yet" })).toBe(true)
})

test("the message box gives way at both ends exactly where nothing can be written", () => {
  const at = (more: Partial<Moved>) => {
    const now = moved(more)
    const there = computerKey(now.machine.id)
    return [dockOf(now, "own", "own"), dockOf(now, there, "own"), dockOf(now, "computers:another", "own")]
  }
  expect(at({ step: "there" })).toEqual(["standing", undefined, undefined])
  expect(at({ step: "there", want: "back" })).toEqual(["standing", "standing", undefined])
  expect(at({ step: "held", want: "go" })).toEqual(["standing", "standing", undefined])
  // Home again: the copy on the server says so, and never takes words that nobody would read.
  expect(at({ step: "home" })).toEqual([undefined, "old", undefined])
  expect(dockOf(undefined, "own", "own")).toBeUndefined()
  // It waits for an answer that still comes: the box stays where the chat works, so that answer can be stopped.
  const busy = ["working"]
  expect(at({ step: "home", want: "go", busy })).toEqual(["waiting", "standing", undefined])
  expect(at({ step: "there", want: "back", busy })).toEqual(["standing", "waiting", undefined])
  expect(at({ step: "held", want: "go", busy })).toEqual(["standing", "standing", undefined])
})
