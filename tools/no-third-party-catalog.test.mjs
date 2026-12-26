import test from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

// OpenRho reads no third-party model catalog: not at runtime, not in a build. The catalog is the bundled snapshot,
// or a mirror a maintainer or user names with OPENRHO_MODELS_URL.
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8")
const files = [
  "packages/ui/vite.config.ts",
  "packages/core/script/models-snapshot.ts",
  "packages/simulation/src/backend/index.ts",
  "packages/core/src/models-dev.ts",
  "packages/cli/src/server-process.ts",
]

test("no shipped or build source names models.opencode.ai", () => {
  for (const file of files) assert.doesNotMatch(read(file), /models\.opencode\.ai/, file)
})

test("the build no longer downloads provider icons; the snapshot refresh needs a named mirror", () => {
  assert.doesNotMatch(read("packages/ui/vite.config.ts"), /fetch\(/)
  assert.match(read("packages/core/script/models-snapshot.ts"), /Set OPENRHO_MODELS_URL/)
})

test("the release bundles the shipped list, and fetches none", () => {
  const release = read(".github/workflows/release.yml")
  const job = release.slice(release.indexOf("\n  models-catalog:"), release.indexOf("name: models-catalog"))
  assert.match(job, /cp packages\/core\/src\/models-dev\/snapshot\.txt \.cache\/models-catalog\/api\.json/)
  assert.doesNotMatch(job, /update-models-snapshot/)
})
