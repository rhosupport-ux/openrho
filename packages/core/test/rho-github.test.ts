import { expect, test } from "bun:test"
import { execFileSync } from "node:child_process"
import { chmod, mkdir, mkdtemp, readdir, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { GitHubAccount } from "@openrho/core/rho/github"
import { GitHub } from "@openrho/schema/github"
import { Schema } from "effect"

const posix = test.skipIf(process.platform === "win32")

// A stand-in for GitHub's program: a shell script, and the files it answers with.
async function gh(body: string, files: Record<string, unknown> = {}) {
  const folder = await mkdtemp(join(tmpdir(), "gh-"))
  await Promise.all(
    Object.entries(files).map(([name, value]) =>
      writeFile(join(folder, name), typeof value === "string" ? value : JSON.stringify(value)),
    ),
  )
  const file = join(folder, "gh")
  await writeFile(file, `#!/bin/sh\ncd "${folder}"\n${body}\n`)
  await chmod(file, 0o755)
  return { file, folder }
}

const row = (number: number, over: object = {}, contexts: object[] = []) => ({
  number,
  title: `Change ${number}`,
  state: "OPEN",
  isDraft: false,
  url: `https://github.com/sam/shop/pull/${number}`,
  headRefName: "change",
  baseRefName: "main",
  updatedAt: "2026-12-23T10:00:00Z",
  reviewDecision: null,
  repository: { nameWithOwner: "sam/shop" },
  author: { login: "sam" },
  commits: { nodes: [{ commit: { statusCheckRollup: contexts.length ? { contexts: { nodes: contexts } } : null } }] },
  ...over,
})
const good = { name: "Speed", status: "COMPLETED", conclusion: "SUCCESS", title: null, detailsUrl: null }
const bad = {
  name: "Phone",
  status: "COMPLETED",
  conclusion: "FAILURE",
  title: "Cut off at 360",
  detailsUrl: "https://x.y/1",
}
const waits = { context: "slow", state: "PENDING", description: null, targetUrl: null }

posix("lists the person's own, the ones that wait for them, and what was merged", async () => {
  const { file } = await gh("cat lists", {
    lists: {
      data: {
        open: {
          nodes: [
            row(1, {}, [good, waits]),
            row(2, { mergeable: "CONFLICTING" }, [bad]),
            row(3, { isDraft: true }, [bad]),
          ],
        },
        asked: { nodes: [row(9, { author: null })] },
        merged: { nodes: [row(4, { state: "MERGED" }, [good])] },
      },
    },
  })
  const { access, items } = await GitHubAccount.pulls({ gh: file })
  expect(access).toBe("ready")
  expect(items.map((item) => [item.number, item.state, item.needsYou])).toEqual([
    [1, "open", false],
    [2, "open", true],
    [3, "draft", false],
    [9, "open", true],
    [4, "merged", false],
  ])
  expect(items.map((item) => item.conflict)).toEqual([undefined, true, undefined, undefined, undefined])
  expect(items[0]?.checks).toEqual({ passed: 1, failed: 0, running: 1 })
  expect(await GitHubAccount.pulls({ gh: null })).toEqual({ access: "no_gh", items: [] })
  const out = await gh("echo 'To get started, please run:  gh auth login' >&2; exit 4")
  expect(await GitHubAccount.pulls({ gh: out.file })).toEqual({ access: "signed_out", items: [] })
  await expect(GitHubAccount.pulls({ gh: (await gh("echo '{}'")).file })).rejects.toThrow("unexpected")
})

posix("reads one with its checks, its change and its talk, the oldest first", async () => {
  const words = (login: string, at: string, body: string) => ({ author: { login }, body, createdAt: at })
  const { file, folder } = await gh(`if [ "$1" = pr ]; then echo '+new'; else echo "$@" > asked; cat one; fi`, {
    one: {
      data: {
        viewer: { login: "ann" },
        repository: {
          pullRequest: {
            ...row(7, {}, [bad, good]),
            body: "Why",
            additions: 38,
            deletions: 12,
            reviewRequests: { nodes: [{ requestedReviewer: { login: "ann" } }, { requestedReviewer: null }] },
            comments: { nodes: [words("bob", "2026-12-23T12:00:00Z", "Later")] },
            reviews: { nodes: [words("ann", "2026-12-23T11:00:00Z", "  ")] },
            reviewThreads: {
              nodes: [
                {
                  isResolved: false,
                  path: "a.ts",
                  comments: { nodes: [words("bob", "2026-12-23T09:00:00Z", "First")] },
                },
                { isResolved: true, path: "b.ts", comments: { nodes: [words("bob", "2026-12-23T08:00:00Z", "Done")] } },
              ],
            },
          },
        },
      },
    },
  })
  const one = await GitHubAccount.detail("https://github.com/sam/shop/pull/7", { gh: file })
  expect(one).toMatchObject({ added: 38, removed: 12, diff: "+new\n", cut: false, pull: { needsYou: true } })
  expect(one.tests[0]).toEqual({ name: "Phone", state: "failed", detail: "Cut off at 360", url: "https://x.y/1" })
  expect(one.talk.map((item) => [item.text, item.file])).toEqual([
    ["First", "a.ts"],
    ["Later", undefined],
  ])
  expect(await Bun.file(join(folder, "asked")).text()).toContain("owner=sam -f name=shop -F number=7")
})

posix("sends a comment as it was written, and only to a pull request", async () => {
  const { file, folder } = await gh(`echo "$@" > asked; cat > text`)
  await GitHubAccount.comment({ url: "https://github.com/sam/shop/pull/7", text: "Yes.\n--delete" }, { gh: file })
  expect(await Bun.file(join(folder, "asked")).text()).toBe(
    "pr comment https://github.com/sam/shop/pull/7 --body-file -\n",
  )
  expect(await Bun.file(join(folder, "text")).text()).toBe("Yes.\n--delete")
  const ok = Schema.is(GitHub.Comment)
  expect(ok({ url: "https://github.com/sam/shop/pull/7", text: "Yes" })).toBe(true)
  expect(ok({ url: "--repo=x", text: "Yes" })).toBe(false)
  expect(ok({ url: "https://github.com/sam/shop/issues/7", text: "Yes" })).toBe(false)
  const clone = Schema.is(GitHub.CloneInput)
  expect(clone({ url: "ext::sh -c touch% x", directory: "/tmp/x" })).toBe(false)
  expect(clone({ url: "git@github.com:sam/shop.git", directory: "/tmp/x" })).toBe(true)
})

posix("knows which repos are already here", async () => {
  const home = await mkdtemp(join(tmpdir(), "repos-"))
  await mkdir(join(home, "shop", ".git"), { recursive: true })
  await writeFile(join(home, "shop", ".git", "config"), `[remote "origin"]\n\turl = git@github.com:Sam/Shop.git\n`)
  const repo = (name: string) => ({
    nameWithOwner: name,
    url: `https://github.com/${name}`,
    isPrivate: true,
    pushedAt: null,
  })
  const page = (nodes: object[], next: string | null) => ({
    data: { viewer: { login: "sam", repositories: { pageInfo: { hasNextPage: !!next, endCursor: next }, nodes } } },
  })
  const { file } = await gh(`case "$*" in *after=two*) cat second;; *) cat first;; esac`, {
    first: page([repo("sam/shop")], "two"),
    second: page([repo("sam/menu")], null),
  })
  expect(await GitHubAccount.repos([join(home, "shop"), home], { gh: file })).toEqual({
    access: "ready",
    login: "sam",
    items: [
      { name: "sam/shop", url: "https://github.com/sam/shop", private: true, directory: join(home, "shop") },
      { name: "sam/menu", url: "https://github.com/sam/menu", private: true },
    ],
  })
})

posix("signs in with gh's own code, and hears when it is done", async () => {
  const { file, folder } = await gh(
    `echo '! First copy your one-time code: AB12-CD34' >&2; while [ ! -f go ]; do sleep 0.05; done; exit 0`,
  )
  expect(await GitHubAccount.signIn({ gh: file })).toEqual({
    state: "waiting",
    code: "AB12-CD34",
    url: "https://github.com/login/device",
  })
  await writeFile(join(folder, "go"), "")
  for (let tries = 0; GitHubAccount.signInState().state === "waiting" && tries < 100; tries++) await Bun.sleep(20)
  expect(GitHubAccount.signInState().state).toBe("done")
  const no = await gh("echo 'error connecting to github.com' >&2; exit 1")
  expect(await GitHubAccount.signIn({ gh: no.file })).toEqual({
    state: "failed",
    message: "error connecting to github.com",
  })
})

posix("copies a repo into a new folder and never over files", async () => {
  const home = await mkdtemp(join(tmpdir(), "clone-"))
  const source = join(home, "source")
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", "-C", source, ...args], { stdio: "ignore" })
  await mkdir(source)
  await writeFile(join(source, "a.txt"), "hello")
  git("init")
  git("add", ".")
  git("commit", "-m", "one")
  const until = async (id: string) => {
    for (let tries = 0; tries < 200; tries++) {
      const item = GitHubAccount.cloneList().find((clone) => clone.id === id)
      if (item?.state !== "running") return item
      await Bun.sleep(20)
    }
  }
  const first = await GitHubAccount.clone({ url: `file://${source}`, directory: "~/Work/shop" }, home, { gh: null })
  expect(first.directory).toBe(join(home, "Work", "shop"))
  expect(await until(first.id)).toMatchObject({ state: "done", percent: 100 })
  expect(await readdir(first.directory)).toContain("a.txt")
  await expect(
    GitHubAccount.clone({ url: `file://${source}`, directory: first.directory }, home, { gh: null }),
  ).rejects.toThrow("already files")
  const lost = await GitHubAccount.clone({ url: `file://${home}/nothing`, directory: join(home, "x") }, home, {
    gh: null,
  })
  expect(await until(lost.id)).toMatchObject({ state: "failed", message: expect.stringContaining("nothing") })
  await GitHubAccount.stopClone(first.id)
  expect(await readdir(first.directory)).toContain("a.txt")
})
