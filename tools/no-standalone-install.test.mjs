import test from "node:test"
import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"

// No standalone CLI install path until the CLI screens are passed: the OpenCode installer script and the desktop's
// "Install CLI…" action that ran it are gone.
const root = new URL("../", import.meta.url)
const read = (path) => readFileSync(new URL(path, root), "utf8")

test("the root install script is deleted and nothing embeds it", () => {
  assert.equal(existsSync(new URL("install", root)), false)
  assert.doesNotMatch(read("packages/desktop/src/main/service/desktop-cli.ts"), /install\?raw|runInstaller/)
  assert.doesNotMatch(read("nix/node_modules.nix"), /\.\.\/install\b/)
})

test("the desktop has no Install CLI menu action", () => {
  for (const file of ["packages/desktop/src/shared/ipc-rpc/menu.ts", "packages/desktop/src/main/native/menu-actions.ts", "packages/app/src/shell/commands/desktop-menu.ts"])
    assert.doesNotMatch(read(file), /installCli/, file)
  assert.doesNotMatch(read("packages/app/src/runtime/i18n/desktop-native.ts"), /desktop\.menu\.installCli/)
})
