import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync, readdirSync } from "node:fs"

// User-visible prose names OpenRho, not OpenCode. The MIT notice and the About credit line stay.
const root = new URL("../", import.meta.url)
const read = (path) => readFileSync(new URL(path, root), "utf8")

test("gui-plugins strings, in every language, say OpenRho", () => {
  for (const plugin of readdirSync(new URL("packages/gui-plugins/src", root), { withFileTypes: true })) {
    if (!plugin.isDirectory()) continue
    const dir = new URL(`packages/gui-plugins/src/${plugin.name}/i18n/`, root)
    let files = []
    try { files = readdirSync(dir) } catch { continue }
    for (const file of files.filter((name) => name.endsWith(".ts"))) {
      const text = readFileSync(new URL(file, dir), "utf8")
      assert.doesNotMatch(text, /OpenCode/, `${plugin.name}/${file}`)
    }
  }
})

test("shared UI and TUI prose name OpenRho", () => {
  assert.match(read("packages/ui/src/i18n/en.ts"), /Saved to OpenRho Secrets/)
  for (const [file, phrase] of [
    ["packages/tui/src/app.tsx", "Update OpenCode"],
    ["packages/tui/src/component/dialog-update.tsx", "Updating OpenCode"],
    ["packages/tui/src/component/error-component.tsx", "OpenCode crash screen"],
    ["packages/tui/src/mini/footer.permission.tsx", "Tell OpenCode"],
    ["packages/tui/src/feature-plugins/system/storybook/highlights.tsx", "Ask OpenCode"],
  ]) assert.ok(!read(file).includes(phrase), `${file}: ${phrase}`)
})

test("the MIT credit line stays", () => {
  assert.match(read("packages/app/src/runtime/i18n/en.ts"), /Built on OpenCode by Anomaly Innovations, Inc\., under the MIT License\./)
})
