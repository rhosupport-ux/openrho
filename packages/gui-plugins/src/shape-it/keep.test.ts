import { expect, test } from "bun:test"
import { applied, type Change, type Part } from "./join"
import { keep } from "./keep"

const part = (id: string, more: Partial<Part> = {}): Part => ({
  id,
  name: id,
  place: [0],
  color: "white",
  cut: null,
  paint: null,
  mesh: { key: id, data: undefined },
  ...more,
})

const write = (parts: readonly Part[]) => new TextEncoder().encode(JSON.stringify(parts))

// The test wrote these bytes itself.
const read = (bytes: Uint8Array): Part[] => JSON.parse(new TextDecoder().decode(bytes))

const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** `gate`, `reading` and `writing` hold a save, a read and a write until they are opened. */
type Room = {
  parts: Part[]
  held: boolean
  disk: Uint8Array
  saves: number
  fail: number
  unread: number
  gate?: Promise<void>
  reading?: Promise<void>
  writing?: Promise<void>
  trouble: (string | undefined)[]
}

/** An editor and a disk. */
function room(start: Part[]) {
  const state: Room = {
    parts: start,
    held: false,
    disk: write(start),
    saves: 0,
    fail: 0,
    unread: 0,
    trouble: [],
  }

  const kept = keep({
    parts: start,
    bytes: state.disk,
    hands: {
      parts: () => state.parts,
      apply: (changes: readonly Change[]) => (state.parts = applied(state.parts, changes)),
      held: () => state.held,
    },
    read: async (bytes) => {
      await state.reading

      return read(bytes)
    },
    write: async (parts) => {
      await state.writing

      return write(parts)
    },
    save: async (bytes) => {
      await state.gate

      if (state.fail-- > 0) throw new Error("disk")
      state.saves++
      state.disk = bytes
    },
    disk: async () => {
      if (state.unread-- > 0) throw new Error("disk")

      return state.disk
    },
    onTrouble: (trouble) => state.trouble.push(trouble),
    rest: 10,
    retry: 10,
  })

  return {
    state,
    kept,
    person(change: (parts: Part[]) => Part[]) {
      state.parts = change(state.parts)
      kept.changed()
    },
    agent(parts: Part[]) {
      state.disk = write(parts)
      kept.receive(state.disk)
    },
    /** An agent whose file no watcher tells about. */
    quiet(parts: Part[]) {
      state.disk = write(parts)
    },
    disk: () => read(state.disk),
  }
}

const move = (id: string, x: number) => (parts: Part[]) =>
  parts.map((item) => (item.id === id ? { ...item, place: [x] } : item))

test("a move is saved once the hand rests, and its echo changes nothing", async () => {
  const it = room([part("lid")])
  it.person(move("lid", 5))
  await wait(60)
  expect(it.disk()).toEqual([part("lid", { place: [5] })])
  it.kept.receive(it.state.disk.slice())
  await wait(40)
  expect(it.state.saves).toBe(1)
})

test("both work at once: the person's move and the agent's colour are on the screen and on disk", async () => {
  const it = room([part("lid"), part("box")])
  it.person(move("lid", 5))
  it.agent([part("lid", { color: "red" }), part("box")])
  await wait(60)
  expect(it.state.parts).toEqual([part("lid", { place: [5], color: "red" }), part("box")])
  expect(it.disk()).toEqual(it.state.parts)
})

test("nothing moves while a part is in the hand, and the agent's change comes when it is let go", async () => {
  const it = room([part("lid")])
  it.state.held = true
  it.agent([part("lid", { color: "red" })])
  await wait(40)
  expect(it.state.parts[0].color).toBe("white")
  it.state.held = false
  it.person(move("lid", 3))
  await wait(60)
  expect(it.disk()).toEqual([part("lid", { place: [3], color: "red" })])
})

test("a file the agent began before the person's save does not move the part back", async () => {
  const it = room([part("lid"), part("box")])
  it.person(move("lid", 5))
  await wait(60)
  it.agent([part("lid"), part("box", { color: "red" })])
  await wait(60)
  expect(it.disk()).toEqual([part("lid", { place: [5] }), part("box", { color: "red" })])
})

test("two agent files close together: a part added and taken away again stays away", async () => {
  const it = room([part("lid")])
  it.agent([part("lid"), part("knob")])
  it.agent([part("lid", { color: "red" })])
  await wait(60)
  expect(it.state.parts).toEqual([part("lid", { color: "red" })])
})

test("a half-written file is not saved over, and the whole one is joined", async () => {
  const it = room([part("lid")])
  it.kept.receive(write([part("lid")]).slice(0, 9))
  it.person(move("lid", 5))
  await wait(12)
  expect(it.state.saves).toBe(0)
  expect(it.state.trouble).toEqual(["file"])
  it.agent([part("lid", { color: "red" })])
  await wait(80)
  expect(it.state.trouble.at(-1)).toBeUndefined()
  expect(it.disk()).toEqual([part("lid", { place: [5], color: "red" })])
})

test("a half-written file that is then whole as we saved it ends the trouble", async () => {
  const it = room([part("lid")])
  it.person(move("lid", 5))
  await wait(40)
  const whole = it.state.disk
  it.kept.receive(whole.slice(0, 9))
  await wait(5)
  it.kept.receive(whole.slice())
  await wait(5)
  expect(it.state.trouble).toStrictEqual(["file", undefined])
  expect(it.state.saves).toBe(1)
})

test("a file its writer left broken is made whole again, also when the person changed nothing", async () => {
  const it = room([part("lid")])
  it.state.disk = write([part("lid")]).slice(0, 9)
  it.kept.receive(it.state.disk)
  await wait(12)
  expect(it.state.saves).toBe(0)
  await wait(80)
  expect(it.disk()).toEqual([part("lid")])
  expect(it.state.saves).toBe(1)
  expect(it.state.trouble).toStrictEqual(["file", undefined])
})

test("closing during a save keeps the last move and what the agent wrote meanwhile", async () => {
  const it = room([part("lid"), part("box")])
  const gate = Promise.withResolvers<void>()
  it.state.gate = gate.promise
  it.person(move("lid", 5))
  await wait(30)
  it.agent([part("lid"), part("box", { color: "red" })])
  it.state.parts = move("lid", 9)(it.state.parts)
  const closed = it.kept.close()
  // The editor is gone: whatever it says now must not reach the file.
  it.state.parts = []
  gate.resolve()
  await closed
  await wait(60)
  expect(it.disk()).toEqual([part("lid", { place: [9] }), part("box", { color: "red" })])
})

test("the tab closed right after the agent wrote keeps both", async () => {
  const it = room([part("lid")])
  it.person(move("lid", 5))
  it.agent([part("lid", { color: "red" })])
  const closed = it.kept.close()
  it.state.parts = []
  await closed
  await wait(60)
  expect(it.disk()).toEqual([part("lid", { place: [5], color: "red" })])
})

test("a save that fails says so and is tried again, also after the view closed", async () => {
  const it = room([part("lid")])
  it.state.fail = 2
  it.person(move("lid", 5))
  await wait(15)
  void it.kept.close()
  await wait(120)
  expect(it.state.trouble).toContain("save")
  expect(it.disk()).toEqual([part("lid", { place: [5] })])
})

test("opening and closing without a change writes nothing", async () => {
  const it = room([part("lid")])
  await it.kept.close()
  await wait(30)
  expect(it.state.saves).toBe(0)
})

test("a part taken in the hand while the agent's file is read does not move", async () => {
  const it = room([part("lid")])
  const reading = Promise.withResolvers<void>()
  it.state.reading = reading.promise
  it.agent([part("lid", { color: "red" })])
  it.state.held = true
  reading.resolve()
  await wait(30)
  expect(it.state.parts).toEqual([part("lid")])
})

test("the agent's file that comes while a save is made ready is not written over", async () => {
  const it = room([part("lid")])
  const writing = Promise.withResolvers<void>()
  it.state.writing = writing.promise
  it.person(move("lid", 5))
  await wait(30)
  it.agent([part("lid", { color: "red" })])
  it.state.writing = undefined
  writing.resolve()
  await wait(60)
  expect(it.state.saves).toBe(1)
  expect(it.disk()).toEqual([part("lid", { place: [5], color: "red" })])
})

test("a file our save landed on is written again, also when the person took the move back", async () => {
  const it = room([part("lid")])
  const gate = Promise.withResolvers<void>()
  it.state.gate = gate.promise
  it.person(move("lid", 5))
  await wait(30)
  it.agent([part("lid", { color: "red" })])
  it.person(move("lid", 0))
  gate.resolve()
  await wait(80)
  expect(it.disk()).toEqual([part("lid", { color: "red" })])
})

test("the printer gets what is on the screen: settling saves at once, and says when it cannot", async () => {
  const it = room([part("lid")])

  it.person(move("lid", 5))
  expect(await it.kept.settled()).toBe(true)
  expect(it.disk()).toEqual([part("lid", { place: [5] })])
  it.state.fail = 9
  it.person(move("lid", 6))
  expect(await it.kept.settled()).toBe(false)
})

test("what the agent wrote is read before a save, also when no news of it came", async () => {
  const it = room([part("a"), part("b")])
  it.quiet([part("a"), part("b", { color: "red" }), part("c")])
  it.person(move("a", 5))
  await wait(80)
  expect(it.disk()).toEqual([part("a", { place: [5] }), part("b", { color: "red" }), part("c")])
  expect(it.state.parts).toEqual(it.disk())
})

test("news that comes after the save joined the file already changes nothing", async () => {
  const it = room([part("a"), part("b")])
  const theirs = [part("a"), part("b", { color: "red" })]
  it.quiet(theirs)
  it.person(move("a", 5))
  await wait(80)
  it.kept.receive(write(theirs))
  await wait(80)
  expect(it.disk()).toEqual([part("a", { place: [5] }), part("b", { color: "red" })])
  expect(it.state.parts).toEqual(it.disk())
})

test("the last save at closing reads the agent's file first", async () => {
  const it = room([part("a"), part("b")])
  it.state.parts = move("a", 5)(it.state.parts)
  it.quiet([part("a"), part("b", { color: "red" })])
  const closed = it.kept.close()
  it.state.parts = []
  await closed
  await wait(60)
  expect(it.disk()).toEqual([part("a", { place: [5] }), part("b", { color: "red" })])
})

test("a half-written file nobody told about is not saved over", async () => {
  const it = room([part("a")])
  it.state.disk = write([part("a", { color: "red" })]).slice(0, 9)
  it.person(move("a", 5))
  await wait(20)
  expect(it.state.saves).toBe(0)
  it.quiet([part("a", { color: "red" })])
  await wait(80)
  expect(it.disk()).toEqual([part("a", { place: [5], color: "red" })])
})

test("a disk that cannot be read once is asked again before a save", async () => {
  const it = room([part("a"), part("b")])
  it.quiet([part("a"), part("b", { color: "red" })])
  it.state.unread = 1
  it.person(move("a", 5))
  await wait(80)
  expect(it.disk()).toEqual([part("a", { place: [5] }), part("b", { color: "red" })])
})
