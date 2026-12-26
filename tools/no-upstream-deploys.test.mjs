import test from "node:test"
import assert from "node:assert/strict"
import { existsSync, readdirSync } from "node:fs"

// We do not deploy to OpenCode's Cloudflare account, and the workflows that did are gone with their pinned targets.
const exists = (path) => existsSync(new URL(`../${path}`, import.meta.url))

test("the OpenCode deploy workflows and their scripts are deleted", () => {
  for (const path of [
    ".github/workflows/deploy.yml",
    ".github/workflows/deploy-files.yml",
    ".github/workflows/deploy-update.yml",
    ".github/release/deploy-data.sh",
    ".github/release/deploy-files.sh",
    ".github/release/deploy-legacy.sh",
    ".github/release/deploy-update.sh",
    ".github/release/targets",
    ".github/release/wrangler",
    ".github/release/cf",
  ])
    assert.equal(exists(path), false, path)
})

test("no workflow is a deploy workflow", () => {
  const workflows = readdirSync(new URL("../.github/workflows/", import.meta.url))
  assert.deepEqual(workflows.filter((name) => /^deploy/.test(name)), [])
})
