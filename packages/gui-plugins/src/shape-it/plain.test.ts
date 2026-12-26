import { expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"
import { plain } from "./plain"

const editor = fs.readFileSync(path.join(import.meta.dir, "../../vendor/shaperho-editor/a/markup.js"), "utf8")

/** The values one rule of a style sheet sets, by name. */
const values = (css: string, selector: RegExp) =>
  Object.fromEntries(
    [...(selector.exec(css)?.[1] ?? "").matchAll(/(--[\w-]+)\s*:\s*([^;{}]+)/g)].map((found) => [
      found[1]!,
      found[2]!.trim(),
    ]),
  )

/** The red, green and blue a value names itself. What it takes from the app (`var`, `color-mix`) is the app's. */
function channels(value: string) {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(value)?.[1]

  if (hex) {
    const whole = hex.length === 3 ? [...hex].map((digit) => digit + digit).join("") : hex

    return [0, 2, 4].map((at) => parseInt(whole.slice(at, at + 2), 16))
  }

  return /^(?:rgba?\()?(\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(value)?.slice(1, 4).map(Number)
}

const light = { editor: /\.room\{(--[^}]*)\}/, ours: /\.room\s*\{([^}]*)\}/ }

const dark = { editor: /\.room\[data-theme=dark\]\{(--[^}]*)\}/, ours: /\.room\[data-theme='dark'\]\s*\{([^}]*)\}/ }

// The dark rule is the stronger one, so what the day says stands at night only where the night says nothing.
const day = { ...values(editor, light.editor), ...values(plain, light.ours) }

const night = { ...day, ...values(editor, dark.editor), ...values(plain, dark.ours) }

test("the editor's panels are the app's: no color of their own, by day or by night", () => {
  expect(Object.keys(values(editor, dark.editor))).toContain("--glass")

  const tinted = Object.entries({ day, night }).flatMap(([time, set]) =>
    Object.entries(set).flatMap(([name, value]) => {
      const found = channels(value)

      return found && Math.max(...found) - Math.min(...found) > 6 ? [`${time} ${name}: ${value}`] : []
    }),
  )

  expect(tinted).toEqual([])
})

// A wholly solid panel over the living color is drawn without its round corners (a white or black square stood behind
// the top bar). One part in a hundred short of solid cures it, and no eye sees the difference.
test("the editor's panels are all but solid: never wholly, never enough to take on the color", () => {
  const through = [day, night].map((set) => Number(/\/\s*(0?\.\d+|1)\s*\)/.exec(set["--glass"]!)?.[1] ?? 1))

  expect(through).toEqual([0.99, 0.99])
})
