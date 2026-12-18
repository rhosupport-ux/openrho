import test from "node:test"
import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"

// The terminal app has no OpenCode Console sign-in, Go usage dialog or limit notices.
const exists = (path) => existsSync(new URL(`../${path}`, import.meta.url))
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8")

test("the TUI usage dialog, limit helpers and sidebar limit are gone", () => {
  for (const path of ["packages/tui/src/component/usage.tsx", "packages/tui/src/util/usage-limits.ts", "packages/tui/src/feature-plugins/sidebar/limit.tsx"])
    assert.equal(exists(path), false, path)
})

test("the free-limit upsell opens our credit page and does not sign in to OpenCode", () => {
  const upsell = read("packages/tui/src/component/dialog-go-upsell.tsx")
  assert.match(upsell, /api\.rhobear\.ai\/buy/)
  assert.doesNotMatch(upsell, /integrationID: "opencode"|oauth\.status|OpenCode/)
})

test("TUI strings name no OpenCode product", () => {
  for (const path of ["packages/tui/src/routes/session/index.tsx", "packages/tui/src/component/dialog-integration.tsx", "packages/tui/src/feature-plugins/system/stats.tsx"])
    assert.doesNotMatch(read(path), /OpenCode (Go|Console|Zen)|>opencode\.ai</, path)
})
