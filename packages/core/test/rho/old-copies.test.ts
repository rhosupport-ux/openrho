import { afterAll, describe, expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, utimesSync, writeFileSync, appendFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { OldCopies } from "../../src/rho/old-copies.js"

const root = mkdtempSync(join(tmpdir(), "old-copies-"))
afterAll(() => rmSync(root, { recursive: true, force: true }))

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { cwd, encoding: "utf8" })

const later = Date.now() + 8 * 24 * 60 * 60 * 1000
let made = 0

/** A project with a remote, and one detached copy of it, the way OpenRho makes copies. */
function setup() {
  const base = join(root, String(++made))
  const remote = join(base, "remote.git")
  const main = join(base, "main")
  const copy = join(base, "copy")
  mkdirSync(base, { recursive: true })
  git(base, "init", "-q", "--bare", "-b", "main", remote)
  git(base, "init", "-q", "-b", "main", main)
  writeFileSync(join(main, "a.txt"), "one\n")
  writeFileSync(join(main, ".gitignore"), "node_modules/\n.env\ndist/\n.next/\n.turbo/\n__pycache__/\n")
  git(main, "add", "-A")
  git(main, "commit", "-qm", "one")
  git(main, "remote", "add", "origin", remote)
  git(main, "push", "-q", "origin", "main")
  git(main, "worktree", "add", "-q", "--detach", copy)
  return { base, remote, main, copy }
}

// The throwaway remote is a folder, so the tests say that a folder counts as "somewhere else".
const look = (input: { main: string; copy: string }, extra: Partial<OldCopies.Input> = {}) =>
  OldCopies.inspect({
    copy: input.copy,
    project: input.main,
    others: [],
    chats: 0,
    now: later,
    offComputer: () => true,
    ...extra,
  })

const kept = async (result: Promise<OldCopies.Verdict>) => {
  const verdict = await result
  expect(verdict.go).toBe(false)
  return verdict.go ? undefined : verdict.why
}

describe("may an old folder copy go", () => {
  test("a clean copy whose work is on the remote, untouched for a week, may go", async () => {
    const it = setup()
    expect(await look(it)).toEqual({ go: true })
  })

  test("rebuildable ignored folders do not keep it", async () => {
    const it = setup()
    mkdirSync(join(it.copy, "node_modules", "x"), { recursive: true })
    writeFileSync(join(it.copy, "node_modules", "x", "i.js"), "1")
    mkdirSync(join(it.copy, ".next"))
    writeFileSync(join(it.copy, ".next", "o.js"), "1")
    mkdirSync(join(it.copy, ".turbo"))
    writeFileSync(join(it.copy, ".turbo", "turbo-build.log"), "1")
    expect(await look(it)).toEqual({ go: true })
  })

  test("an ignored file inside a folder named dist keeps it", async () => {
    const it = setup()
    mkdirSync(join(it.copy, "dist"))
    writeFileSync(join(it.copy, "dist", "secret.txt"), "kept\n")
    expect(await kept(look(it))).toBe("ignored")
  })

  test("an ignored file that does not come back keeps it", async () => {
    const it = setup()
    writeFileSync(join(it.copy, ".env"), "A=1\n")
    expect(await kept(look(it))).toBe("ignored")
  })

  test("a changed file keeps it", async () => {
    const it = setup()
    appendFileSync(join(it.copy, "a.txt"), "two\n")
    expect(await kept(look(it))).toBe("changes")
  })

  test("an untracked file keeps it", async () => {
    const it = setup()
    writeFileSync(join(it.copy, "new.txt"), "x")
    expect(await kept(look(it))).toBe("changes")
  })

  test("a change git was told not to see keeps it", async () => {
    const it = setup()
    git(it.copy, "update-index", "--assume-unchanged", "a.txt")
    appendFileSync(join(it.copy, "a.txt"), "hidden\n")
    expect(await kept(look(it))).toBe("hidden")
  })

  test("a commit that is on no remote keeps it, also on a detached HEAD", async () => {
    const it = setup()
    appendFileSync(join(it.copy, "a.txt"), "two\n")
    git(it.copy, "commit", "-qam", "two")
    expect(await kept(look(it))).toBe("commits")
  })

  test("a commit left behind in the copy's own history keeps it", async () => {
    const it = setup()
    appendFileSync(join(it.copy, "a.txt"), "two\n")
    git(it.copy, "commit", "-qam", "two")
    git(it.copy, "checkout", "-q", "--detach", "origin/main")
    expect(await kept(look(it))).toBe("commits")
  })

  test("a pushed commit does not keep it", async () => {
    const it = setup()
    appendFileSync(join(it.copy, "a.txt"), "two\n")
    git(it.copy, "commit", "-qam", "two")
    git(it.copy, "push", "-q", "origin", "HEAD:refs/heads/other")
    expect(await look(it)).toEqual({ go: true })
  })

  test("a remote that is only a folder on this computer is not 'on the server'", async () => {
    const it = setup()
    expect(await kept(look(it, { offComputer: undefined }))).toBe("no-remote")
  })

  test("a commit deleted on the server keeps it, because the server is asked again", async () => {
    const it = setup()
    appendFileSync(join(it.copy, "a.txt"), "two\n")
    git(it.copy, "commit", "-qam", "two")
    git(it.copy, "push", "-q", "origin", "HEAD:refs/heads/other")
    git(it.remote, "update-ref", "-d", "refs/heads/other")
    expect(await kept(look(it))).toBe("commits")
  })

  test("a server that cannot be asked keeps it", async () => {
    const it = setup()
    rmSync(it.remote, { recursive: true, force: true })
    expect(await kept(look(it))).toBe("unreachable")
  })

  test("something put aside (stash) in the copy keeps it", async () => {
    const it = setup()
    appendFileSync(join(it.copy, "a.txt"), "two\n")
    git(it.copy, "stash", "-q")
    expect(await kept(look(it))).toBe("stash")
  })

  test("a chat in it keeps it", async () => {
    const it = setup()
    expect(await kept(look(it, { chats: 1 }))).toBe("chat")
  })

  test("written within the last seven days keeps it", async () => {
    const it = setup()
    expect(await kept(look(it, { now: Date.now() }))).toBe("recent")
  })

  test("an old date on the folder does not hide a file written yesterday", async () => {
    const it = setup()
    const old = new Date(later - 30 * 24 * 60 * 60 * 1000)
    mkdirSync(join(it.copy, ".next"))
    writeFileSync(join(it.copy, "a.txt"), "one\n")
    utimesSync(join(it.copy, "a.txt"), new Date(later - 24 * 60 * 60 * 1000), new Date(later - 24 * 60 * 60 * 1000))
    utimesSync(it.copy, old, old)
    expect(await kept(look(it))).toBe("recent")
  })

  test("a link from the project into the copy keeps it", async () => {
    const it = setup()
    mkdirSync(join(it.copy, ".next"))
    symlinkSync(join(it.copy, ".next"), join(it.main, "shared"), "junction")
    expect(await kept(look(it))).toBe("linked")
  })

  test("a locked copy stays", async () => {
    const it = setup()
    git(it.main, "worktree", "lock", it.copy)
    expect(await kept(look(it))).toBe("locked")
  })

  test("the project folder itself is never a copy", async () => {
    const it = setup()
    expect(await kept(look({ main: it.main, copy: it.main }))).toBe("main")
  })

  test("a folder git cannot read stays", async () => {
    const it = setup()
    const other = join(it.base, "plain")
    mkdirSync(other)
    expect(await kept(look({ main: it.main, copy: other }))).toBe("unreadable")
  })

  // A gitlink without .gitmodules is invisible to `git status`, so whatever is inside its folder is not seen.
  test("a folder git takes for a nested repository keeps it", async () => {
    const it = setup()
    git(it.copy, "update-index", "--add", "--cacheinfo", `160000,${git(it.copy, "rev-parse", "HEAD").trim()},sub`)
    git(it.copy, "commit", "-qm", "gitlink")
    git(it.copy, "push", "-q", "origin", "HEAD:refs/heads/gitlink")
    mkdirSync(join(it.copy, "sub"), { recursive: true })
    writeFileSync(join(it.copy, "sub", "secret.txt"), "only here\n")
    expect(await kept(look(it))).toBe("unreadable")
  })
})
