import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// The engine sidecar runs in the user's process list and installs under their config folder: it is openrho-cli.
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8")
const files = [
  "packages/desktop/electron-builder.config.ts",
  "packages/desktop/src/main/service/desktop-cli.ts",
  "packages/desktop/src/main/service/sidecar-probe.ts",
  "packages/desktop/script/utils.ts",
  "packages/desktop/script/dev.ts",
  "packages/desktop/perf/startup.bench.ts",
  "packages/desktop/.gitignore",
  ".github/release/sign-desktop-macos.sh",
]

test("the desktop sidecar and its version file are openrho-cli, never opencode-cli", () => {
  for (const file of files) assert.doesNotMatch(read(file), /opencode-cli/, file)
  assert.match(read("packages/desktop/src/main/service/desktop-cli.ts"), /openrho-cli\.version/)
  assert.match(read("packages/desktop/electron-builder.config.ts"), /"openrho-cli\.exe"/)
})
