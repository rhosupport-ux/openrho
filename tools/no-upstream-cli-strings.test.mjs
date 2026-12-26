import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// The Rust terminal app's limit and upsell lines name no OpenCode plan or Console.
const errors = readFileSync(new URL("../packages/cli-rs/crates/tui/src/routes/session/messages/errors.rs", import.meta.url), "utf8")

test("the limit notices say nothing about OpenCode Go or Console", () => {
  assert.doesNotMatch(errors, /OpenCode (Go|Console)/)
  assert.match(errors, /Add credit → /)
})
