import { expect, test } from "bun:test"
import path from "node:path"
import { configDirectories, projectConfigDirectories } from "../../src/util/config-directories"

test("a project's own folder is read under both names, ours last so it wins", () => {
  const project = path.resolve("/work/shop")
  expect(projectConfigDirectories(project, project)).toEqual([
    // Their name in pieces: the own-name rename must not turn it into ours.
    path.join(project, [".open", "code"].join("")),
    path.join(project, ".openrho"),
  ])
  expect(configDirectories("/config", project).at(-1)).toBe(path.join(project, ".openrho"))
})
