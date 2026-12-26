import { expect, test } from "bun:test"
import { carryBrowserStorage } from "./legacy-name"

function browser(limit: number) {
  const kept = new Map([
    ["opencode-theme-id", "dark"],
    ["opencode.global.dat:language", "de"],
    ["other", "x"],
  ])

  return {
    kept,
    get length() {
      return kept.size
    },
    key: (index: number) => [...kept.keys()][index] ?? null,
    getItem: (key: string) => kept.get(key) ?? null,
    removeItem: (key: string) => void kept.delete(key),
    setItem: (key: string, value: string) => {
      if (kept.size >= limit) throw new Error("full")
      kept.set(key, value)
    },
  }
}

test("what the browser kept moves to our names", () => {
  const storage = browser(10)

  carryBrowserStorage(storage, "opencode")
  expect(storage.kept.has("opencode-theme-id")).toBe(true)

  carryBrowserStorage(storage, "openrho")
  expect([...storage.kept].sort()).toEqual([
    ["openrho-theme-id", "dark"],
    ["openrho.global.dat:language", "de"],
    ["other", "x"],
  ])
})

test("a full browser loses nothing and throws nothing", () => {
  const storage = browser(0)

  carryBrowserStorage(browser(0), "openrho")
  storage.setItem = (key, value) => {
    if (key.startsWith("openrho")) throw new Error("full")
    storage.kept.set(key, value)
  }

  carryBrowserStorage(storage, "openrho")

  expect(storage.kept.get("opencode-theme-id")).toBe("dark")
  expect(storage.kept.size).toBe(3)
})
