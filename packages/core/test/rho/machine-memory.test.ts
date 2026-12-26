import { expect, test } from "bun:test"
import {
  byChat,
  macChats,
  memAvailable,
  state,
  total,
  vmStatAvailable,
  windowsTable,
  type Program,
} from "../../src/rho/machine-memory"

const GIGABYTE = 1024 * 1024 * 1024

test("Linux takes MemAvailable, and an old kernel's free memory plus its caches", () => {
  expect(
    memAvailable(
      ["MemTotal:       16000000 kB", "MemFree:          800000 kB", "MemAvailable:    1200000 kB"].join("\n"),
    ),
  ).toBe(1_200_000 * 1024)
  // A kernel before 3.14 has no MemAvailable: what can be given out is free memory, buffers and cache.
  expect(
    memAvailable(
      [
        "MemTotal:       16000000 kB",
        "MemFree:          800000 kB",
        "Buffers:          200000 kB",
        "Cached:          900000 kB",
      ].join("\n"),
    ),
  ).toBe(1_900_000 * 1024)
  expect(memAvailable("nothing to read")).toBeUndefined()
})

test("macOS counts free, inactive, speculative and purgeable pages at the page size it reports", () => {
  const text = [
    "Mach Virtual Memory Statistics: (page size of 16384 bytes)",
    "Pages free:                                1000.",
    "Pages active:                             90000.",
    "Pages inactive:                            2000.",
    "Pages speculative:                          500.",
    "Pages purgeable:                            250.",
    "Pages wired down:                         40000.",
  ].join("\n")
  expect(vmStatAvailable(text)).toBe((1000 + 2000 + 500 + 250) * 16384)
  // Without its page size the numbers mean nothing, and a guess would be worse than none.
  expect(vmStatAvailable("Pages free: 1000.")).toBeUndefined()
})

test("Windows reads the three numbers each program prints and skips anything else", () => {
  const text = ["0 0 8192", "4 0 14606336", "236 4 67309568", "", "not a row"].join("\r\n")
  expect(windowsTable(text)).toEqual([
    { pid: 0, parent: 0, bytes: 8192 },
    { pid: 4, parent: 0, bytes: 14606336 },
    { pid: 236, parent: 4, bytes: 67309568 },
  ])
})

test("macOS finds the chat a program carries at the end of its command line", () => {
  const text = [
    "  100 /bin/zsh -c sleep 10 OPENRHO_SESSION_ID=ses_a",
    "  200 /usr/bin/node server.js",
    "  300 /bin/bash -c ls OPENRHO_SESSION_ID=ses_b",
  ].join("\n")
  expect([...macChats(text)]).toEqual([
    [100, "ses_a"],
    [300, "ses_b"],
  ])
})

test("a chat holds its terminal, everything under it, and every program that carries its name", () => {
  const engine = 10
  const programs: Program[] = [
    // The engine itself, and a helper it runs that belongs to nobody.
    { pid: engine, parent: 1, bytes: 300 },
    { pid: 11, parent: engine, bytes: 50 },
    // Chat A: a terminal it opened, the shell under it, and a tool the engine started for it.
    { pid: 20, parent: engine, bytes: 100 },
    { pid: 21, parent: 20, bytes: 40 },
    { pid: 22, parent: 21, bytes: 5 },
    { pid: 30, parent: engine, bytes: 60, chat: "a" },
    // Chat B: one terminal, no children.
    { pid: 40, parent: engine, bytes: 200 },
  ]
  const terminals = new Map([
    [20, "a"],
    [40, "b"],
  ])

  expect(byChat(programs, terminals, engine)).toEqual([
    { id: "a", bytes: 205 },
    { id: "b", bytes: 200 },
  ])
})

test("a program that carries a chat but sits under another chat's terminal stays with its own", () => {
  const engine = 1
  const programs: Program[] = [
    { pid: 5, parent: engine, bytes: 10 },
    { pid: 6, parent: 5, bytes: 20, chat: "b" },
  ]
  expect(byChat(programs, new Map([[5, "a"]]), engine)).toEqual([
    { id: "b", bytes: 20 },
    { id: "a", bytes: 10 },
  ])
})

test("this computer answers with its own memory, and counts the chats that are working", async () => {
  const snapshot = await state({ working: ["one", "two"] })
  expect(snapshot.total).toBe(total())
  expect(snapshot.total).toBeGreaterThan(0)
  expect(snapshot.available).toBeGreaterThanOrEqual(0)
  expect(snapshot.available).toBeLessThanOrEqual(snapshot.total)
  expect(snapshot.working).toBe(2)
  // Programs of other engines on this computer say their chat too; the server names only its own (server's test).
  for (const chat of snapshot.chats) expect(chat.bytes).toBeGreaterThan(0)
  expect(snapshot.total).toBeGreaterThan(GIGABYTE / 4)
})

test("the list of programs is read only once memory runs low, however often the card asks", async () => {
  const all = total()
  const asked: number[] = []
  const read = (left: number) =>
    state(
      { working: ["one"], terminals: new Map([[7, "a"]]) },
      {
        available: async () => left,
        programs: async () => {
          asked.push(left)
          return [{ pid: 7, parent: 1, bytes: 40 }]
        },
      },
    )

  // Half of the memory is free: no program is started to look, and no chat is said to hold anything.
  expect((await read(all / 2)).chats).toEqual([])
  expect(asked).toEqual([])
  expect((await read(all / 10)).chats).toEqual([{ id: "a", bytes: 40 }])
  expect(asked).toEqual([all / 10])
})
