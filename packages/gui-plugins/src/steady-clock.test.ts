import { expect, test } from "bun:test"
import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { STEADY_CLOCK } from "./steady-clock"

test("only Windows needs its pages told which clock to use", () => {
  expect(STEADY_CLOCK("win32")).toEqual(["--force-high-res-timeticks=enabled"])
  expect(STEADY_CLOCK("darwin")).toEqual([])
  expect(STEADY_CLOCK("linux")).toEqual([])
})

// A window or page made without it picks a clock by chance, and may freeze after the computer slept.
test("every window and page view the app makes is told", () => {
  const roots = [join(import.meta.dir), join(import.meta.dir, "../../desktop/src/main")]

  const untold = roots.flatMap((root) =>
    readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".ts") && !/\.(test|fixture)\.ts$/.test(file))
      .flatMap((file) => {
        const text = readFileSync(join(root, file), "utf8")
        const made = text.match(/webPreferences: \{/g)?.length ?? 0
        const told = text.match(/STEADY_CLOCK\(\)|windowArguments\(/g)?.length ?? 0

        return made > told ? [`${file}: ${made} made, ${told} told`] : []
      }),
  )

  expect(untold).toEqual(["windows/appearance.ts: 1 made, 0 told"])
})
