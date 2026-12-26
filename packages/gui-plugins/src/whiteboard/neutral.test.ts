import { expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"

// The package names its stylesheet only for a "development" or "production" build and a test is neither, so it is
// found beside the script the package gives by default.
const theirs = fs.readFileSync(
  path.join(path.dirname(Bun.resolveSync("@excalidraw/excalidraw", import.meta.dir)), "index.css"),
  "utf8",
)

const ours = fs.readFileSync(path.join(import.meta.dir, "whiteboard.css"), "utf8")

/** The variables the rules for exactly this selector set, the later one winning. */
const variables = (css: string, selector: string) =>
  Object.fromEntries(
    [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((rule) =>
        rule[1]!
          .split(";")
          .at(-1)!
          .split(",")
          .some((part) => part.trim() === selector),
      )
      .flatMap((rule) =>
        [...rule[2]!.matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)].map((found) => [found[1]!, found[2]!.trim()]),
      ),
  )

/** The two colors Excalidraw paints a picked tool's tile with: the tile and the sign on it. */
const tile = ["--color-surface-primary-container", "--color-on-primary-container"]

function tinted(set: Record<string, string>) {
  return tile.filter((name) => {
    const channels = [1, 3, 5].map((at) => parseInt(set[name]!.slice(at, at + 2), 16))

    return Math.max(...channels) - Math.min(...channels) > 6
  })
}

const light = ".excalidraw"

const dark = ".excalidraw.theme--dark"

// The dark rule is the stronger one, so what the day says stands at night only where the night says nothing.
const day = (css: string[]) => Object.assign({}, ...css.map((sheet) => variables(sheet, light)))

const night = (css: string[]) => Object.assign(day(css), ...css.map((sheet) => variables(sheet, dark)))

test("the board's picked tool tile is the app's: no color of its own, by day or by night", () => {
  expect(tinted(day([theirs]))).toEqual(tile)
  expect(tinted(night([theirs]))).toEqual(tile)

  expect(tinted(day([theirs, ours]))).toEqual([])
  expect(tinted(night([theirs, ours]))).toEqual([])
})
