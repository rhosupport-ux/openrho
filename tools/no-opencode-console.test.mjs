import test from "node:test"
import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"

// OpenRho has no OpenCode Console sign-in, Go usage meter or OpenCode free models: the screens for them are gone.
const exists = (path) => existsSync(new URL(`../${path}`, import.meta.url))
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8")

test("the app has no Console, Go usage or account-header screens", () => {
  for (const path of [
    "packages/app/src/usage",
    "packages/app/src/providers/connect/console.tsx",
    "packages/app/src/providers/models/picker-header.tsx",
    "packages/app/src/settings/providers/console-extensions.ts",
    "packages/app/src/settings/providers/console-link.tsx",
    "packages/app/src/settings/providers/go-usage.tsx",
    "packages/app/src/session/composer/go-limit-tray.tsx",
  ])
    assert.equal(exists(path), false, path)
})

test("the English strings name no OpenCode product", () => {
  const en = read("packages/app/src/runtime/i18n/en.ts")
  assert.doesNotMatch(en, /OpenCode (Go|Console|Zen|Free)/)
  assert.doesNotMatch(en, /"(usage\.|provider\.connect\.console\.|provider\.connect\.opencode\.)/)
})

test("the connect dialog has no Console steps", () => {
  const machine = read("packages/app/src/providers/connect/dialog-machine.ts")
  assert.doesNotMatch(machine, /CONSOLE_INTEGRATION|console-start|console-key|console-sign-in|no-models/)
})
