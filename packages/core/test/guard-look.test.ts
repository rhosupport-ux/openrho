import { afterAll, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs"
import os from "node:os"
import path from "node:path"
import { GuardLook } from "../src/guard/look"

const root = mkdtempSync(path.join(os.tmpdir(), "guard-look-"))
afterAll(() => rmSync(root, { recursive: true }))
const git = (...words: string[]) =>
  spawnSync("git", ["-c", "user.name=sam", "-c", "user.email=sam@shop.example", ...words], { cwd: root })
const put = (file: string, text: string) => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
  writeFileSync(path.join(root, file), text)
}

test("what git says about a folder that is to be deleted", () => {
  git("init", "-q")
  put(".gitignore", "bin/\n")
  for (const name of ["same", "dist", "conf", "own"]) put(`${name}/a.json`, "a")
  git("add", "-A")
  git("commit", "-qm", "one")
  put("dist/a.json", "two hours of work")
  git("update-index", "--skip-worktree", "conf/a.json")
  put("conf/a.json", "mine")
  git("update-index", "--assume-unchanged", "own/a.json")
  put("own/a.json", "mine")
  put("bin/mine.sh", "#!/bin/sh")
  put("new/a.txt", "x")
  const { spare } = GuardLook.local(undefined)
  const said = ["same", "dist", "conf", "own", "bin", "new"].map((name) => spare?.(path.join(root, name)))
  expect(said).toEqual(["kept", "changed", "changed", "changed", "ignored", undefined])
})

test("a folder that holds anything git does not is no copy of what git has", () => {
  put(".gitignore", "bin/\n*.local\nnode_modules/\ndist/\n")
  for (const name of ["ignored", "fresh", "nested", "junk", "made"]) put(`${name}/a.json`, "a")
  git("add", ".gitignore", "ignored", "fresh", "nested", "junk", "made")
  git("commit", "-qm", "two")
  put("ignored/keys.local", "mine")
  put("fresh/new.txt", "mine")
  put("junk/node_modules/x/index.js", "x")
  put("made/dist/letter.txt", "mine")
  const inner = path.join(root, "nested", "part")
  mkdirSync(inner)
  spawnSync("git", ["init", "-q"], { cwd: inner })
  writeFileSync(path.join(inner, "a.txt"), "a")
  const commit = ["-c", "user.name=sam", "-c", "user.email=sam@shop.example", "commit", "-qm", "inner"]
  spawnSync("git", ["add", "-A"], { cwd: inner })
  spawnSync("git", commit, { cwd: inner })
  const { spare } = GuardLook.local(undefined)
  const said = () => ["ignored", "fresh", "nested", "junk", "made"].map((name) => spare?.(path.join(root, name)))
  expect(said()).toEqual(["changed", "changed", "changed", "changed", "changed"])
  // Taken into the project as a project of its own, its history still stands in there only.
  git("add", "nested/part")
  git("commit", "-qm", "three")
  expect(spare?.(path.join(root, "nested"))).toBe("changed")
  // A copy of a project in an ignored folder, its history renamed.
  put("tmp/copy/a.txt", "a")
  renameSync(path.join(inner, ".git"), path.join(root, "tmp", "copy", "old-git"))
  put(".gitignore", "tmp/\n")
  expect(spare?.(path.join(root, "tmp"))).toBe("changed")
})

test("whether something in a folder looks made by a program", () => {
  put("coverage/house.pdf", "policy")
  put("site/deep/index.html", "<p>")
  mkdirSync(path.join(root, "empty"))
  const { built } = GuardLook.local(undefined)
  expect(["coverage", "site", "empty", "bin", "none"].map((name) => built?.(path.join(root, name)))).toEqual([
    false,
    true,
    true,
    false,
    undefined,
  ])
})
