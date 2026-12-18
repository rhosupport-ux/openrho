import { expect, test } from "bun:test"
import fs from "node:fs"
import path from "node:path"

// OpenRho is a hard fork: the terminal app sends people to our docs and credit page, never to OpenCode's.
const root = path.join(import.meta.dir, "../..")
const SOURCES = [
  "tui/src/app.tsx",
  "tui/src/component/dialog-go-upsell.tsx",
  "cli-rs/crates/tui/src/features/system_commands.rs",
  "cli-rs/crates/tui/src/dialogs/go_upsell.rs",
  "cli-rs/crates/tui/src/routes/session/messages/errors.rs",
]

for (const file of SOURCES) {
  test(`${file} links nothing on opencode.ai`, () => {
    expect(fs.readFileSync(path.join(root, file), "utf8")).not.toContain("opencode.ai")
  })
}
