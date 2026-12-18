import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"

// The engine ships from these sources. OpenCode's host stays in one place, as a refusal (models-dev.ts), and nowhere
// else: no docs link, no console page, no update feed, no internal key named after it.
const root = new URL("../", import.meta.url).pathname
const ALLOWED = new Set(["packages/core/src/models-dev.ts"])
const DIRS = ["core", "cli", "ai", "schema", "server", "tui", "sdk", "client", "protocol", "session", "util", "plugin", "codemode"]

test("engine sources name opencode.ai only in the refusal", () => {
  const found = DIRS.flatMap((dir) => {
    try {
      return execFileSync("grep", ["-rlE", "opencode\\.ai", `packages/${dir}/src`, ...(dir === "schema" ? ["packages/schema/script"] : []), "--include=*.ts", "--include=*.tsx", "--include=*.md", "--include=*.json"], {
        cwd: root,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      })
        .split("\n")
        .filter(Boolean)
    } catch {
      return []
    }
  }).filter((file) => !ALLOWED.has(file) && !file.includes("/i18n/"))

  assert.deepEqual(found, [])
})
