import test from "node:test"
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"

// What a person reads (a dialog, a web page, a CLI line) says OpenRho and `rho`, never OpenCode or `opencode <command>`.
// Upstream credits, licences and compat names (opencode.json, .opencode/, @opencode-ai/*, OPENCODE_*) are not matched:
// the pattern wants the capitalised word OpenCode, or the lower-case command followed by a subcommand.
const root = new URL("../", import.meta.url).pathname
const SHOWN = [
  "packages/server/src/handlers/server.ts",
  "packages/core/src/tool/plugin/websearch.ts",
  "packages/cli/src/commands/handlers/pair.ts",
  // 2.5.6: what `rho --help`, `rho uninstall`, a service or machine error, a push notification and the MCP hint say.
  "packages/cli/src/commands/commands.ts",
  "packages/cli/src/commands/handlers/uninstall.ts",
  "packages/cli/src/commands/handlers/acp.ts",
  "packages/cli/src/commands/handlers/machine/common.ts",
  "packages/cli/src/commands/handlers/mcp/auth.ts",
  "packages/server/src/process.ts",
  "packages/core/src/machine/driver.ts",
  "packages/core/src/push/watcher.ts",
  "packages/core/src/plugin/host.ts",
  // 2.5.7: every other hint that tells a person which command to type.
  "packages/cli/src/acp/service.ts",
  "packages/cli/src/mini-host.ts",
  "packages/cli/src/mini.ts",
  "packages/cli/src/server-process.ts",
  "packages/cli/src/commands/handlers/stats.ts",
  "packages/cli/src/services/remote-tunnel.ts",
  "packages/cli/src/services/service-config.ts",
  "packages/tui/src/component/dialog-pair.tsx",
]
const NAMED = /OpenCode|\bopencode (pair|auth|run|serve|service|web|upgrade|uninstall|models|mcp|mini|machine|acp|attach|session|export|import|stats)\b/
// A line that quotes a string literal: comments and identifiers like OpenCodeTools are not user-visible.
const literal = (line) => /^\s*(\/\/|\*|\/\*)/.test(line) === false && /["'`].*(OpenCode[ ,)]|OpenCode'|OpenCode"|OpenCode\.|\bopencode [a-z])/.test(line)

test("the pairing page, the web search dialog, the pair command, rho --help and the service, machine and notification text name OpenRho", () => {
  const found = SHOWN.flatMap((file) =>
    readFileSync(root + file, "utf8")
      .split("\n")
      .map((line, i) => ({ file, line: i + 1, text: line.trim() }))
      .filter(({ text }) => NAMED.test(text) && literal(text)),
  )
  assert.deepEqual(found, [])
})

// The rest of the engine still has older lines; this count may only fall. Lower it when you fix some.
const BASELINE = 37
test("user-visible OpenCode strings in the engine only fall", () => {
  const out = execFileSync("grep", ["-rnE", "OpenCode |OpenCode'|OpenCode\"|OpenCode\\.|`opencode ", "packages/core/src", "packages/server/src", "packages/cli/src", "--include=*.ts", "--include=*.tsx"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
  const lines = out.split("\n").filter(Boolean).filter((l) => literal(l.slice(l.indexOf(":", l.indexOf(":") + 1) + 1)))
  assert.ok(lines.length <= BASELINE, `${lines.length} lines, baseline ${BASELINE}`)
})
