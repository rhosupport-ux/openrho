import { describe, expect, test } from "bun:test"
import {
  entriesOf,
  entryKey,
  first,
  found,
  hostOf,
  naming,
  kept,
  nextWaiting,
  openNamed,
  planOf,
  put,
  seen,
  sorted,
  strangeHost,
  title,
  type Entry,
  type Tile,
} from "./model"

const tile = (key: string, more: Partial<Tile> = {}): Tile => ({
  ...{ key, title: key, program: "sh", folder: "/work", state: "quiet", stateAt: 0, lines: [], cols: 80, rows: 24 },
  phones: [],
  ...more,
})

const entry = (key: string, more: Partial<Tile> = {}, server = "box"): Entry => {
  const made = tile(key, more)

  return { key: entryKey(server, made), server, tile: made }
}

const at = (key: string, server = "box") => `${server}\0${key}`

test("a terminal is called by its short name, else by its tmux window", () => {
  const tmux = { session: "hq", window: "claude", index: 2 }
  expect(title(tile("a", { name: "claude-a", tmux }))).toBe("claude-a")
  expect(title(tile("a", { tmux }))).toBe("hq: claude")
  expect(title(tile("a", { tmux: { ...tmux, window: "" } }))).toBe("hq: 2")
  expect(title(tile("a", { title: "", program: "vim" }))).toBe("vim")
})

test("a saved name that nothing runs for is there to be started; one that runs is there once", () => {
  const names = [
    { name: "claude-a", target: { tmux: { session: "hq", window: "claude" } } },
    { name: "shop", target: { command: "ssh me@shop" } },
  ]

  const list = entriesOf("box", [tile("tmux:hq:@1", { name: "claude-a" }), tile("x")], names)
  expect(list.map((item) => [item.tile.key, item.idle])).toEqual([
    ["tmux:hq:@1", undefined],
    ["x", undefined],
    ["name:shop", true],
  ])
  expect(first(list, 6)).toHaveLength(2)
})

test("a machine that shows another fingerprint is told by ssh's own words", () => {
  const last = (line: string) => ({ state: "stopped" as const, at: 1, exitCode: 255, lines: ["", line] })
  const strange = "Host key for [shop]:22 has changed and you have requested strict checking."

  const names = [strange, "Connection refused"].map((line, at) => ({
    name: `n${at}`,
    target: { host: "shop" },
    last: last(line),
  }))

  expect(entriesOf("box", [], names).map((entry) => strangeHost(entry.tile))).toEqual([true, false])
})

test("naming a window means that very one, keeps what the name could start, and takes no other's name", () => {
  const window = tile("tmux:hq:@7", { tmux: { session: "hq", window: "claude", index: 2 } })
  const names = [
    { name: "old", target: { tmux: { session: "hq", window: "claude" }, command: "claude -c", cwd: "/work" } },
    { name: "taken", target: { command: "npm run dev" } },
  ]
  const tmux = { session: "hq", window: "@7" }

  expect(naming(window, names, "claude-a")).toEqual({ tmux })
  expect(naming({ ...window, name: "old" }, names, "new")).toEqual({ tmux, command: "claude -c", cwd: "/work" })
  expect(naming({ ...window, name: "old" }, names, "old")).toEqual({ tmux, command: "claude -c", cwd: "/work" })
  expect(naming({ ...window, name: "old" }, names, "taken")).toBeUndefined()
  // A new terminal has no window yet.
  expect([naming(undefined, names, "taken"), naming(undefined, names, "free")]).toEqual([undefined, {}])
})

test("a new name whose terminal does not open is given back: the sheet's next try is not told it is taken", async () => {
  const saved = new Map<string, { cwd?: string }>()
  const opened = tile("name:typo", { name: "typo" })
  const api = {
    name: {
      set: async (input: { name: string; cwd?: string }) => saved.set(input.name, { cwd: input.cwd }),
      remove: async (input: { name: string }) => saved.delete(input.name),
    },
    open: async (input: { name: string }) => {
      if (saved.get(input.name)?.cwd === "/no/such") throw new Error("There is no such folder")
      return opened
    },
  }
  const names = () => [...saved].map(([name, target]) => ({ name, target }))

  await expect(openNamed(api, "typo", { cwd: "/no/such" })).rejects.toThrow("There is no such folder")
  expect(naming(undefined, names(), "typo")).toEqual({})
  expect(await openNamed(api, "typo", { cwd: "/work" })).toBe(opened)
  expect(names()).toEqual([{ name: "typo", target: { cwd: "/work" } }])

  // When it cannot be given back either, the person still reads why it did not open.
  const away = { ...api, name: { ...api.name, remove: () => Promise.reject(new Error("away")) } }
  await expect(openNamed(away, "other", { cwd: "/no/such" })).rejects.toThrow("There is no such folder")
})

test("another machine may be pasted with its ssh command", () => {
  expect(["me@shop", " shop:2222 ", "ssh me@shop", "ssh -p 2222 me@shop", "ssh me@shop -p2222"].map(hostOf)).toEqual([
    "me@shop",
    "shop:2222",
    "me@shop",
    "me@shop:2222",
    "me@shop:2222",
  ])
  // Anything else goes on as it is, and is refused in words.
  expect(["", "ssh -J hop me@shop", "ssh -p 22 me@shop:23"].map(hostOf)).toEqual([
    "",
    "ssh -J hop me@shop",
    "ssh -p 22 me@shop:23",
  ])
})

test("the list has the named ones first and never moves with their state", () => {
  const list = [entry("z"), entry("w10", { name: "w10" }), entry("w2", { name: "w2", state: "needs_you" })]
  expect(sorted(list).map((item) => item.tile.key)).toEqual(["w2", "w10", "z"])
})

test("search takes every word, in the name, the session, the program or the folder", () => {
  const list = [
    entry("a", { name: "claude-a", folder: "/work/shop" }),
    entry("b", { tmux: { session: "hq", window: "codex", index: 1 } }),
  ]

  expect(found(list, "CLAUDE shop").map((item) => item.tile.key)).toEqual(["a"])
  expect(found(list, "hq cod").map((item) => item.tile.key)).toEqual(["b"])
  expect(found(list, "hq shop")).toEqual([])
  // The last folder only: every path begins alike.
  expect(found(list, "work").map((item) => item.tile.key)).toEqual(["b"])
  expect(found(list, " ")).toHaveLength(2)
})

describe("the jump key", () => {
  const list = [
    entry("late", { state: "needs_you", stateAt: 30 }),
    entry("busy", { state: "working", stateAt: 1 }),
    entry("early", { state: "needs_you", stateAt: 10 }),
    entry("mid", { state: "needs_you", stateAt: 20 }, "laptop"),
  ]

  test("goes to who waits longest, then on through all of them and round again", () => {
    expect(nextWaiting(list)?.tile.key).toBe("early")
    expect(nextWaiting(list, at("busy"))?.tile.key).toBe("early")
    expect(nextWaiting(list, at("early"))?.tile.key).toBe("mid")
    expect(nextWaiting(list, at("mid", "laptop"))?.tile.key).toBe("late")
    expect(nextWaiting(list, at("late"))?.tile.key).toBe("early")
  })
  test("goes nowhere when none waits, or only the one that has the keys", () => {
    expect(nextWaiting([entry("a")])).toBeUndefined()
    expect(nextWaiting([entry("a", { state: "needs_you" })], at("a"))).toBeUndefined()
  })
})

test("a computer that does not answer keeps its terminals on the list, and they ask for nobody", () => {
  const old = entriesOf("box", [tile("a", { state: "needs_you" })], [{ name: "shop", target: {} }], true)
  expect(old.map((entry) => [entry.tile.key, entry.away])).toEqual([
    ["a", true],
    ["name:shop", true],
  ])
  expect(nextWaiting(old)).toBeUndefined()
  expect(first(old, 2)).toEqual([])
  // What stood in a place stays there.
  expect(kept([at("a")], old, new Set())).toEqual([at("a")])
})

describe("places", () => {
  test("a terminal goes to the free place, and with none free to the one that has the keys", () => {
    expect(put([], 2, "a", 0)).toEqual({ places: ["a", undefined], focused: 0 })
    expect(put(["a"], 2, "b", 0)).toEqual({ places: ["a", "b"], focused: 1 })
    expect(put(["a", "b"], 2, "c", 0)).toEqual({ places: ["c", "b"], focused: 0 })
    expect(put(["a", undefined, undefined], 3, "b", 2)).toEqual({ places: ["a", undefined, "b"], focused: 2 })
  })
  test("one that is on the screen gets the keys and stays where it is", () => {
    expect(put(["a", "b", "c"], 3, "c", 0)).toEqual({ places: ["a", "b", "c"], focused: 2 })
  })
  test("fewer places hide the rest and more bring them back; none is ever in two", () => {
    expect(seen(["a", "b", "c", "d"], 2)).toEqual(["a", "b"])
    expect(put(["a", "b", "c", "d"], 2, "d", 0)).toEqual({ places: ["d", "b", "c", undefined], focused: 0 })
  })
  test("at first: who needs the person, then who works", () => {
    const list = [entry("q"), entry("w", { state: "working" }), entry("n", { state: "needs_you" })]
    expect(first(list, 2)).toEqual([at("n"), at("w")])
  })
  test("a place is freed only when its computer answered without that terminal", () => {
    const list = [entry("a")]
    expect(kept([at("a"), at("gone"), at("far", "laptop"), undefined], list, new Set(["box"]))).toEqual([
      ...[at("a"), undefined, at("far", "laptop"), undefined],
    ])
  })
})

test("what is left on the plan belongs to the program in the terminal", () => {
  const plans = [
    { harness: "claude", window: "five_hour", leftPercent: 40, asOf: 1000 },
    { harness: "claude", window: "week", leftPercent: 12, asOf: 1000 },
    { harness: "codex", window: "week", leftPercent: 5, asOf: 1000 },
  ] as const

  expect(planOf(tile("a", { program: "claude" }), plans, 1000)?.leftPercent).toBe(12)
  expect(planOf(tile("a", { program: "/usr/bin/codex" }), plans, 1000)?.leftPercent).toBe(5)
  expect(planOf(tile("a", { program: "vim" }), plans, 1000)).toBeUndefined()
})
