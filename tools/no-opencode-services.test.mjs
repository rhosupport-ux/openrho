import test from "node:test"
import assert from "node:assert/strict"
import { existsSync, readFileSync } from "node:fs"

// OpenCode's hosted services (data site, files, legacy and update Workers) and the packages that only they used are not ours.
const root = new URL("../", import.meta.url)

test("OpenCode's services and their packages are removed", () => {
  for (const path of ["services/data", "services/files", "services/legacy", "services/update", "packages/data", "packages/nav-menus"])
    assert.equal(existsSync(new URL(path, root)), false, path)
})

test("the workspace and lockfile no longer name them", () => {
  const manifest = readFileSync(new URL("package.json", root), "utf8")
  assert.doesNotMatch(manifest, /services\/\*|packages\/data/)
  assert.doesNotMatch(readFileSync(new URL("bun.lock", root), "utf8"), /@opencode\/(data|files|legacy|update|nav-menus)/)
})
