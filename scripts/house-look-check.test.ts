import { test, expect } from "bun:test"
import { fileURLToPath } from "node:url"

test("repository check", () => {
  const root = fileURLToPath(new URL("../", import.meta.url))
  const result = Bun.spawnSync(["bun", "run", "check"], { cwd: root, stdout: "inherit", stderr: "inherit" })
  expect(result.exitCode).toBe(0)
}, 240_000)
