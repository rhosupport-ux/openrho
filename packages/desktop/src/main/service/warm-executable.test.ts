import { expect, test } from "bun:test"
import { warmExecutable } from "./warm-executable"

test("the caller's thread keeps running while a new executable is held up", async () => {
  let ticks = 0
  const timer = setInterval(() => ticks++, 20)
  const problem = await warmExecutable(process.execPath, ["-e", "Bun.sleepSync(600)"])
  clearInterval(timer)

  expect(problem).toBeUndefined()
  expect(ticks).toBeGreaterThan(5)
})

test("a missing executable answers instead of throwing", async () => {
  expect(await warmExecutable("/nowhere/openrho-cli")).toContain("ENOENT")
})
