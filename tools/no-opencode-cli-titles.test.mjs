import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// The terminal title, the update and permission prompts, the ACP agent name and the CLI help name OpenRho.
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8")
const cases = [
  ["packages/cli-rs/crates/tui/src/features/title.rs", /"OpenCode"|OC \| /],
  ["packages/cli-rs/crates/tui/src/features/attention/notify.rs", /"OpenCode"/],
  ["packages/cli-rs/crates/tui/src/features/update_notification.rs", /Update OpenCode/],
  ["packages/cli-rs/crates/mini/src/shell.rs", /"OpenCode"|OC \| /],
  ["packages/cli-rs/crates/mini/src/footers/permission.rs", /Tell OpenCode/],
  ["packages/cli-rs/crates/tui/src/routes/session/permission.rs", /Tell OpenCode/],
  ["packages/cli-rs/crates/acp/src/service.rs", /"name": "OpenCode"/],
  ["packages/cli-rs/crates/service/src/stop.rs", /not the OpenCode server/],
  ["packages/cli-rs/crates/cli/src/args.rs", /OpenCode command line interface|Upgrade OpenCode|Uninstall OpenCode|Run OpenCode with|start OpenCode in/],
  ["packages/cli-rs/crates/tui/src/plugins/sidebar_footer.rs", /OpenCode includes free models/],
  ["packages/tui/src/app.tsx", /OC \| |Update OpenCode/],
  ["packages/tui/src/mini/runtime.lifecycle.ts", /OC \| |"OpenCode"/],
]

test("terminal titles and prompts in both CLIs say OpenRho", () => {
  for (const [file, banned] of cases) assert.doesNotMatch(read(file), banned, file)
})
