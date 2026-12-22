import test from "node:test"
import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"

// The Rust TUI's usage dialogs, sidebar limit, prompt-row limit label and low-limit toasts all read OpenCode
// Console's limits; the TypeScript TUI dropped them (#64), so the Rust one does too.
const root = new URL("../packages/cli-rs/crates/tui/", import.meta.url).pathname
const read = (file) => readFileSync(`${root}${file}`, "utf8")

test("cli-rs has no usage dialogs, sidebar limit or limit label", () => {
  for (const file of ["dialogs/usage.rs", "dialogs/usage_model.rs", "plugins/sidebar_limit.rs"])
    assert.equal(existsSync(`${root}src/${file}`), false, file)

  assert.doesNotMatch(read("src/dialogs/mod.rs"), /\busage\b|usage_model/)
  assert.doesNotMatch(read("src/plugins/mod.rs"), /sidebar_limit/)
  assert.doesNotMatch(read("src/local.rs"), /current_usage|limit_label|load_served_usage|served_by_console/)
  assert.doesNotMatch(read("src/dialogs/model.rs"), /usage_alerts|usage\.show/)
  assert.doesNotMatch(read("src/prompt/metadata.rs"), /limit/)
})
