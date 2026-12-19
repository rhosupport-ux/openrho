import test from "node:test"
import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"

// The Rust TUI's Go upsell dialog sold OpenCode's plan; the free-limit stop now only restores the prompt, and the
// transcript notice points at our credit page.
const root = new URL("../packages/cli-rs/", import.meta.url).pathname

test("cli-rs has no Go upsell dialog", () => {
  for (const file of ["go_upsell.rs", "go_upsell_art.rs"])
    assert.equal(existsSync(`${root}crates/tui/src/dialogs/${file}`), false, file)

  const mod = readFileSync(`${root}crates/tui/src/dialogs/mod.rs`, "utf8")
  assert.doesNotMatch(mod, /go_upsell/)
  const local = readFileSync(`${root}crates/tui/src/local.rs`, "utf8")
  assert.doesNotMatch(local, /go_memory|go_upsell/)
  const errors = readFileSync(`${root}crates/tui/src/routes/session/messages/errors.rs`, "utf8")
  assert.doesNotMatch(errors, /go_upsell/)
})
