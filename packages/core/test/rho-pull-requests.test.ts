import { expect, test } from "bun:test"
import { chmod, mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PullRequests } from "@openrho/core/rho/pull-requests"

// The shape of `gh pr list --json` 2.106, from a real answer.
const row = (more: object = {}) => ({
  author: { id: "U_1", is_bot: false, login: "robin", name: "Robin" },
  baseRefName: "main",
  headRefName: "fix/door",
  isDraft: false,
  number: 7,
  reviewDecision: "",
  state: "OPEN",
  statusCheckRollup: [],
  title: "Fix the door",
  updatedAt: "2026-12-23T05:38:52Z",
  url: "https://github.com/acme/shop/pull/7",
  ...more,
})
const run = (conclusion: string, status = "COMPLETED") => ({ __typename: "CheckRun", name: "test", status, conclusion })

test("a pull request says how it stands", () => {
  const [open, draft, merged, closed] = PullRequests.parse(
    JSON.stringify([
      row({ reviewDecision: "REVIEW_REQUIRED", mergeable: "MERGEABLE" }),
      row({ isDraft: true, reviewDecision: null, mergeable: "CONFLICTING" }),
      row({ state: "MERGED", reviewDecision: "APPROVED" }),
      row({ state: "CLOSED", reviewDecision: "CHANGES_REQUESTED", author: null }),
    ]),
  )
  expect(open).toEqual({
    number: 7,
    title: "Fix the door",
    state: "open",
    url: "https://github.com/acme/shop/pull/7",
    branch: "fix/door",
    base: "main",
    author: "robin",
    updatedAt: "2026-12-23T05:38:52Z",
    checks: null,
    review: "waiting",
  })
  expect(draft).toMatchObject({ state: "draft", review: null, conflict: true })
  expect(merged).toMatchObject({ state: "merged", review: "approved" })
  expect(closed).toMatchObject({ state: "closed", review: "changes_requested", author: "" })
})

test("its checks are counted: runs and commit statuses, a skipped one not at all", () => {
  const rows = [
    run("SUCCESS"),
    run("NEUTRAL"),
    run("SKIPPED"),
    run("FAILURE"),
    run("CANCELLED"),
    run("", "IN_PROGRESS"),
    run("", "QUEUED"),
    { __typename: "StatusContext", context: "sandbox", state: "SUCCESS" },
    { __typename: "StatusContext", context: "slow", state: "PENDING" },
    { __typename: "StatusContext", context: "bad", state: "ERROR" },
  ]
  expect(PullRequests.parse(JSON.stringify([row({ statusCheckRollup: rows })]))[0]?.checks).toEqual({
    passed: 3,
    failed: 3,
    running: 3,
  })
  expect(PullRequests.parse(JSON.stringify([row({ statusCheckRollup: [run("SKIPPED")] })]))[0]?.checks).toBeNull()
})

// A stand-in for GitHub's program, as a shell script.
async function gh(body: string) {
  const file = join(await mkdtemp(join(tmpdir(), "gh-")), "gh")
  await writeFile(file, `#!/bin/sh\n${body}\n`)
  await chmod(file, 0o755)
  return file
}

test.skipIf(process.platform === "win32")("each thing that can be missing has its own word", async () => {
  const ask = (file: string | null) => PullRequests.list({ directory: tmpdir(), gh: file })
  expect(await ask(null)).toEqual({ access: "no_gh", items: [] })
  expect(await ask(await gh("echo 'To get started with GitHub CLI, please run:  gh auth login' >&2; exit 4"))).toEqual({
    access: "signed_out",
    items: [],
  })
  expect(await ask(await gh("echo 'HTTP 401: Bad credentials' >&2; exit 1"))).toMatchObject({ access: "signed_out" })
  expect(await ask(await gh("echo 'no git remotes found' >&2; exit 1"))).toMatchObject({ access: "no_remote" })
  await expect(ask(await gh("echo 'error connecting to api.github.com' >&2; exit 1"))).rejects.toThrow("connecting")
  await expect(ask(await gh("echo hello"))).rejects.toThrow("unexpected")
})

test.skipIf(process.platform === "win32")("it asks only to read, in the folder", async () => {
  const directory = await mkdtemp(join(tmpdir(), "repo-"))
  const file = await gh(`pwd > "$PWD/asked"; echo "$@" >> "$PWD/asked"; echo '[]'`)
  expect(await PullRequests.list({ directory, gh: file, state: "all", limit: 5 })).toEqual({
    access: "ready",
    items: [],
  })
  const asked = await Bun.file(join(directory, "asked")).text()
  expect(asked).toContain(directory)
  expect(asked).toContain("pr list --state all --limit 5 --json number,title,")
})
