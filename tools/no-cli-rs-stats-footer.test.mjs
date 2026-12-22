import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// The stats screens close with our site, as the TypeScript ones do (packages/cli/src/commands/handlers/stats.ts),
// not OpenCode's; their parity fixtures hold the same text.
const root = new URL("../packages/cli-rs/", import.meta.url).pathname
const read = (file) => readFileSync(`${root}${file}`, "utf8")

test("the Rust stats screens and their fixtures end with rhobear.ai", () => {
  for (const file of [
    "crates/tui/src/plugins/stats.rs",
    "crates/cli/src/commands/stats.rs",
    "parity/scenarios/C.3/narrow.pty.ts",
    "parity/fixtures/C.3/stats.json",
    "parity/fixtures/E.14/stats/poster.json",
  ])
    assert.doesNotMatch(read(file), /opencode\.ai/, file)
  assert.match(read("crates/tui/src/plugins/stats.rs"), /rhobear\.ai/)
  assert.match(read("crates/cli/src/commands/stats.rs"), /rhobear\.ai/)
})
