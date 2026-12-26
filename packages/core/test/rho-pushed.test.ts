import { describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import fs from "node:fs/promises"
import path from "node:path"
import { PushedBranches } from "@openrho/core/rho/pushed"
import { tmpdir } from "./fixture/tmpdir"

const git = (folder: string, ...args: string[]) =>
  execFileSync("git", ["-C", folder, "-c", "user.name=Sam", "-c", "user.email=sam@example.com", ...args], {
    stdio: "pipe",
  }).toString()

async function shop(root: string) {
  const far = path.join(root, "far", "shop.git")
  const near = path.join(root, "shop")
  await fs.mkdir(far, { recursive: true })
  execFileSync("git", ["init", "-q", "--bare", "-b", "main", far])
  execFileSync("git", ["init", "-q", "-b", "main", near])
  await fs.writeFile(path.join(near, "a.txt"), "one\ntwo\n")
  git(near, "add", ".")
  git(near, "commit", "-qm", "first")
  git(near, "remote", "add", "origin", far)
  git(near, "push", "-q", "origin", "main")
  return { near, far }
}

describe("pushed branches", () => {
  test("come from git's own log, also quiet ones, worktrees and copies; a fetch is none", async () => {
    await using tmp = await tmpdir()
    const { near, far } = await shop(tmp.path)
    const [first] = await PushedBranches.since([near], Date.now() - 5_000)
    expect(first).toMatchObject({ repo: "shop", branch: "main", base: "main", page: null, files: 0 })

    const tree = path.join(tmp.path, "tree")
    git(near, "worktree", "add", "-q", "-b", "fix/price", tree)
    await fs.writeFile(path.join(tree, "a.txt"), "one\nthree\nfour\n")
    git(tree, "commit", "-qam", "price")
    await new Promise((resolve) => setTimeout(resolve, 2_100))
    const from = Date.now()
    git(tree, "push", "-q", "origin", "fix/price")
    expect(await PushedBranches.since([path.join(tree)], from)).toMatchObject([
      { folder: tree, branch: "fix/price", base: "main", files: 1, additions: 2, deletions: 1 },
    ])

    const copy = path.join(tmp.path, "copy")
    execFileSync("git", ["clone", "-q", far, copy])
    git(copy, "fetch", "-q")
    expect(await PushedBranches.since([copy], from)).toEqual([])
    expect(await PushedBranches.since([tmp.path], from)).toEqual([])
  })

  test("the branch a folder is on, also when nobody pushed it here, by its name on the other side", async () => {
    await using tmp = await tmpdir()
    const { near } = await shop(tmp.path)
    expect(await PushedBranches.here(near)).toMatchObject({ repo: "shop", branch: "main", base: "main", at: 0 })

    git(near, "remote", "set-url", "origin", "https://github.com/sam/shop.git")
    git(near, "switch", "-qc", "price")
    expect(await PushedBranches.here(near)).toMatchObject({
      repo: "sam/shop",
      branch: "price",
      base: "main",
      page: "https://github.com/sam/shop/compare/main...price?expand=1",
      files: 0,
    })

    git(near, "config", "branch.price.remote", "origin")
    git(near, "config", "branch.price.merge", "refs/heads/fix/price")
    expect(await PushedBranches.here(near)).toMatchObject({ branch: "fix/price" })

    git(near, "switch", "-q", "--detach")
    expect(await PushedBranches.here(near)).toBeUndefined()
    git(near, "switch", "-q", "main")
    git(near, "remote", "remove", "origin")
    expect(await PushedBranches.here(near)).toBeUndefined()
    expect(await PushedBranches.here(tmp.path)).toBeUndefined()
  })

  test("a command's folders and an address without its key", () => {
    expect(PushedBranches.places("cd web && git push", "/w")).toEqual(["/w", "/w/web"])
    expect(PushedBranches.places("git -C ../x push", "/w")).toEqual(["/w", "/x"])
    expect(PushedBranches.places("gh repo clone sam/shop; cd shop; git push", "/w")).toEqual(["/w", "/w/shop"])
    expect(PushedBranches.address("https://sam:secret@github.com/sam/shop.git")).toEqual({
      host: "github.com",
      repo: "sam/shop",
    })
    expect(PushedBranches.address("git@github.com:sam/shop.git")).toEqual({ host: "github.com", repo: "sam/shop" })
    expect(PushedBranches.address("/srv/shop.git")).toEqual({ repo: "shop" })
  })

  test("GitHub says what became of it", async () => {
    await using tmp = await tmpdir()
    const gh = path.join(tmp.path, "gh")
    const row = {
      number: 7,
      title: "Prices",
      state: "MERGED",
      isDraft: false,
      url: "https://github.com/sam/shop/pull/7",
      headRefName: "fix",
      baseRefName: "main",
      updatedAt: "2026-12-24T00:00:00Z",
      mergeCommit: { oid: "abc" },
    }
    await fs.writeFile(
      gh,
      `#!/bin/sh
case "$*" in
  *"pr list"*) echo '${JSON.stringify([row])}';;
  *statuses*) echo "ok https://shop.example";;
  *deployments*) echo 12;;
  *"pr create"*) echo "$*" > "${tmp.path}/asked"; echo https://github.com/sam/shop/pull/8;;
esac`,
      { mode: 0o755 },
    )
    const note: PushedBranches.Note = {
      repo: "sam/shop",
      branch: "fix",
      base: "main",
      folder: tmp.path,
      at: 1,
      files: 1,
      additions: 1,
      deletions: 1,
      page: "https://github.com/sam/shop/compare/main...fix?expand=1",
      pull: null,
      live: null,
    }
    expect(await PushedBranches.look(note, { gh })).toMatchObject({
      pull: { number: 7, state: "merged" },
      live: "https://shop.example",
    })
    expect(await PushedBranches.open(note, true, { gh })).toBe("https://github.com/sam/shop/pull/8")
    expect(await fs.readFile(path.join(tmp.path, "asked"), "utf8")).toBe(
      "pr create -R sam/shop --head fix --base main --fill --draft\n",
    )
    await expect(PushedBranches.open({ ...note, base: "fix" }, true, { gh })).rejects.toThrow("no other branch")
  })
})
