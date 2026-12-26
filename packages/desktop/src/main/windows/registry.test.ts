import { describe, expect, test } from "bun:test"
import type { Schema } from "effect"
import { createWindowRegistry, selectAppWindow } from "./registry"

// What the settings file can hold under the window list's key, garbage included.
function setup(initial: Schema.Json = []) {
  const state = { stored: initial }

  const registry = createWindowRegistry<{ name: string }>({
    read: () => state.stored,
    write: (ids) => {
      state.stored = ids
    },
  })

  return { registry, state }
}

function opened(...ids: string[]) {
  const app = setup()

  for (const id of ids) app.registry.register(id, { name: id })

  return app
}

describe("window registry", () => {
  test("restores persisted ids and ignores malformed entries", () => {
    expect(setup(["a", "", 42, "b"]).registry.persisted()).toEqual(["a", "b"])
    expect(setup("junk").registry.persisted()).toEqual([])
    expect(setup(undefined).registry.persisted()).toEqual([])
  })

  test("registers each id once and forgets a deliberately closed window", () => {
    const app = opened("a", "a", "b")
    expect(app.state.stored).toEqual(["a", "b"])
    expect(app.registry.get("a")).toEqual({ name: "a" })
    expect(app.registry.get("missing")).toBeUndefined()
    expect(app.registry.closed("a", false)).toBe(true)
    expect(app.state.stored).toEqual(["b"])
  })

  test("keeps ids for relaunch when the last window closes or the app quits", () => {
    const last = opened("a")
    expect(last.registry.closed("a", false)).toBe(false)
    expect(last.state.stored).toEqual(["a"])
    expect(setup(last.state.stored).registry.persisted()).toEqual(["a"])

    const quitting = opened("a", "b")
    expect(quitting.registry.closed("a", true)).toBe(false)
    expect(quitting.registry.closed("b", true)).toBe(false)
    expect(quitting.state.stored).toEqual(["a", "b"])
  })

  test("tracks the last focused window and falls back on close", () => {
    const app = opened("a", "b")
    app.registry.focused("a")
    expect(app.registry.lastFocused()).toEqual({ name: "a" })
    app.registry.closed("a", false)
    expect(app.registry.lastFocused()).toEqual({ name: "b" })
    app.registry.closed("b", false)
    expect(app.registry.lastFocused()).toBeUndefined()
  })
})

describe("the app window that had focus last", () => {
  const win = (closed = false) => ({ isDestroyed: () => closed })
  const main = win()
  const other = win()
  const settings = win()

  test("a plugin's own window with focus is not an app window", () => {
    expect(selectAppWindow({ focused: win(), main: [main, other], last: main, settings })).toBe(main)
    expect(selectAppWindow({ focused: win(), main: [], last: undefined, settings: undefined })).toBeNull()
  })

  test("a focused main window wins over the one focused before it", () => {
    expect(selectAppWindow({ focused: other, main: [main, other], last: main, settings })).toBe(other)
  })

  test("the Settings window counts only when no main window is left", () => {
    expect(selectAppWindow({ focused: settings, main: [main], last: main, settings })).toBe(main)
    expect(selectAppWindow({ focused: settings, main: [], last: win(true), settings })).toBe(settings)
  })
})
