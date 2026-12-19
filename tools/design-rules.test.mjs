// The design rule runner: a page full of planted tricks must be flagged, an honest version of it must not.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"
import { dirname, join } from "node:path"

const root = dirname(fileURLToPath(import.meta.url))
process.env.PLAYWRIGHT_MODULE ??= createRequire(join(root, "../packages/app/package.json")).resolve("@playwright/test")
const { runRules } = await import("../.opencode/skills/design-rules/run.mjs")
const fixture = (name) => join(root, "fixtures/design-rules", name)
const rows = (results, checker) => results.filter((r) => r.checker === checker).flatMap((r) => r.rows)

test("flags fake social proof, a pre-ticked add-on, confirmshaming and two primary actions", async () => {
  const results = await runRules(fixture("tricky.html"), { only: ["commerce", "ux"], widths: [390] })
  assert.equal(results.filter((r) => r.error).length, 0, JSON.stringify(results.filter((r) => r.error)))
  const commerce = rows(results, "commerce").map((r) => r.rule).join("\n")
  assert.match(commerce, /social proof/)
  assert.match(commerce, /pre-ticked/)
  assert.match(commerce, /confirmshaming/)
  assert.match(commerce, /trial/)
  assert.ok(rows(results, "ux").length > 0, "two primary buttons in one view")
})

test("passes the honest version of the same offer", async () => {
  const results = await runRules(fixture("honest.html"), { only: ["commerce", "ux"], widths: [390] })
  assert.deepEqual(rows(results, "commerce"), [])
  assert.deepEqual(rows(results, "ux"), [])
})

test("every checker runs without a script error at both widths", async () => {
  const results = await runRules(fixture("honest.html"))
  assert.equal(results.length, 12)
  assert.deepEqual(results.filter((r) => r.error), [])
})
