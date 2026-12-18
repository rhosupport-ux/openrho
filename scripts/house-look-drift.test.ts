import { test, expect } from "bun:test"
import { fileURLToPath } from "node:url"

test("house look changed-line gate", () => {
  const root = fileURLToPath(new URL("../", import.meta.url))
  const result = Bun.spawnSync(["node", "packages/ui/src/theme/rhobear-design/scripts/drift-check.mjs", "--changed", "origin/main"], { cwd: root, stdout: "pipe", stderr: "pipe" })
  const output = result.stdout.toString() + result.stderr.toString()
  console.log(output)
  expect(result.exitCode).toBe(0)
  expect(output).toContain("no drift")
})
