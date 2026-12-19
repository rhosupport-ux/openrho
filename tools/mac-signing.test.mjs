import test from "node:test"
import assert from "node:assert/strict"
import { existsSync, readFileSync, statSync } from "node:fs"

const root = new URL("../", import.meta.url).pathname
const workflow = readFileSync(`${root}.github/workflows/openrho-desktop-build.yml`, "utf8")

// The macOS job signs with the Developer ID, notarises, staples and proves it (same flow and secret names as
// rhobear-capturd's release.yml). Without the secrets it still builds, ad hoc signed.
test("the macOS build signs and notarises with the Developer ID secrets", () => {
  for (const name of ["MAC_DEVID_P12_B64", "MAC_DEVID_P12_PASSWORD", "ASC_KEY_ID", "ASC_ISSUER_ID", "ASC_KEY_P8_B64"])
    assert.match(workflow, new RegExp(`${name}: \\$\\{\\{ secrets\\.${name} \\}\\}`), name)
  assert.match(workflow, /packages\/desktop\/script\/sign-mac\.sh/)
  assert.match(workflow, /MAC_SIGNED/)
})

test("sign-mac.sh signs inside out, notarises, staples and checks with spctl", () => {
  const file = `${root}packages/desktop/script/sign-mac.sh`
  assert.equal(existsSync(file), true)
  assert.ok(statSync(file).mode & 0o111, "executable")
  const script = readFileSync(file, "utf8")
  for (const step of ["--options runtime", "--entitlements", "notarytool submit", "stapler staple", "stapler validate", "spctl --assess"])
    assert.ok(script.includes(step), step)
  assert.equal(existsSync(`${root}packages/desktop/resources/mac/entitlements.plist`), true)
})

// The public repo cannot read the private house-look repo, so it carries the files the app uses; the build skips the
// deploy-key fetch when they are already there.
test("the house-look step is skipped when the public tree already carries the files", () => {
  const steps = workflow.split("      - name: House look (rhobear-design submodule)").slice(1)
  assert.equal(steps.length, 2, "the desktop job and the CLI job both fetch the house look")
  for (const step of steps)
    assert.match(step.split("      - name:")[0], /if \[ -f "\$path\/tokens\.css" \]; then echo "house look already in the tree"; exit 0; fi/)
})
