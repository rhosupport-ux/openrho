import test from "node:test"
import assert from "node:assert/strict"
import { readdirSync, readFileSync } from "node:fs"

// The TUI themes carried a `$schema` pointing at OpenCode's server. We publish no TUI theme schema, so they carry none.
const dir = new URL("../packages/tui/src/theme/assets/", import.meta.url)
const files = readdirSync(dir, { recursive: true }).filter((name) => String(name).endsWith(".json"))

test("no TUI theme names an OpenCode schema", () => {
  assert.ok(files.length > 30)
  for (const name of files) assert.doesNotMatch(readFileSync(new URL(String(name), dir), "utf8"), /opencode\.ai/, String(name))
})

test("the Rust theme catalog and its parity fixture name none either", () => {
  for (const path of ["packages/cli-rs/crates/ui/src/theme/generated/themes.json", "packages/cli-rs/parity/fixtures/U.1/tokens.json"])
    assert.doesNotMatch(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"), /opencode\.ai\/theme\.json/, path)
})
