import test from "node:test"
import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"

// The tree is published as the public OpenRho repo (rhobear-operations releases/public-sync.mjs): its root carries
// no worker leftovers, no internal build-box notes, no CRM metadata, and sends people to us, not to OpenCode.
const root = new URL("../", import.meta.url).pathname
const read = (file) => readFileSync(`${root}${file}`, "utf8")

test("the root has no leftovers or internal notes", () => {
  for (const file of ["RESULT.md", "mwg58.log", "screenshot-uk.png", "salesforce", "RHO.md", ".github/CODEOWNERS", ".github/TEAM_MEMBERS"])
    assert.equal(existsSync(`${root}${file}`), false, file)
})

test("security reports, contributing and issue templates point at us", () => {
  assert.match(read("SECURITY.md"), /security@rhobear\.ai/)
  for (const file of ["SECURITY.md", "CONTRIBUTING.md", ".github/ISSUE_TEMPLATE/config.yml", ".github/ISSUE_TEMPLATE/bug-report.yml"])
    // models.dev is the open model catalog we read, not OpenCode's.
    assert.doesNotMatch(read(file).replaceAll("anomalyco/models.dev", ""), /anomalyco|anoma\.ly|discord\.gg\/opencode|OpenCode/, file)
})
