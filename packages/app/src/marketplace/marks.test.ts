import { expect, test } from "bun:test"
import { readdirSync } from "node:fs"
import { join } from "node:path"

/**
 * The makers whose own rules let us show their mark (read 2026-12-23, the sentences are in SOURCES.md). Everybody else
 * gets a letter: a new file here needs the maker's rule first.
 */
const ALLOWED = ["canva", "deskrho", "figma", "github", "linear", "telegram"]

test("a maker's mark is shown only where its rules allow it", () => {
  const files = [join(import.meta.dir, "marks"), join(import.meta.dir, "../openrho/first-minute/marks")].flatMap(
    (dir) => readdirSync(dir).filter((file) => file !== "SOURCES.md"),
  )

  expect(files.map((file) => file.replace(/\.\w+$/, "")).filter((name) => !ALLOWED.includes(name))).toEqual([])
})
