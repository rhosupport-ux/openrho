import test from "node:test"
import assert from "node:assert/strict"
import { existsSync, readFileSync, readdirSync } from "node:fs"

const root = new URL("../", import.meta.url).pathname

// The README is the first page anyone sees. It is ours: no OpenCode install line, download page, community link or
// copy of OpenCode's translated READMEs. The credit line stays.
test("README is OpenRho's, with no localized OpenCode copies", () => {
  const copies = readdirSync(root).filter((file) => /^README\..+\.md$/.test(file))
  assert.deepEqual(copies, [])

  const text = readFileSync(new URL("../README.md", import.meta.url), "utf8")
  assert.equal(existsSync(new URL("../README.md", import.meta.url)), true)
  assert.doesNotMatch(text.replace("Built on OpenCode by Anomaly Innovations, Inc., under the MIT License.", ""), /opencode/i)
  assert.match(text, /rhobear\.ai/)
})
