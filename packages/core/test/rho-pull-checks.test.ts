import { expect, test } from "bun:test"
import { chmod, mkdtemp, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { PullChecks } from "@openrho/core/rho/pull-checks"

// The shape of `gh pr checks --json name,state,bucket,link,workflow` (gh 2.106), from a real answer.
const run = (more: object = {}) => ({
  bucket: "pass",
  completedAt: "2026-12-23T05:38:52Z",
  description: "",
  event: "",
  link: "https://github.com/acme/shop/actions/runs/123/job/456",
  name: "build",
  startedAt: "2026-12-23T05:30:00Z",
  state: "SUCCESS",
  workflow: "CI",
  ...more,
})

const PULL = "https://github.com/acme/shop/pull/7"

test("every check keeps its name and what it stands at", () => {
  const items = PullChecks.parse(
    JSON.stringify([
      run(),
      run({
        bucket: "fail",
        link: "https://circleci.com/gh/acme/shop/1",
        name: "ci/circleci: test",
        state: "FAILURE",
        workflow: "",
      }),
      run({ bucket: "skipping", name: "lint", state: "SKIPPED" }),
      run({ bucket: "pending", name: "deploy", state: "IN_PROGRESS" }),
      run({ bucket: null, name: "old", state: "SUCCESS" }),
    ]),
  )

  expect(items.map((item) => [item.name, item.state, item.word])).toEqual([
    ["build", "passed", "SUCCESS"],
    ["ci/circleci: test", "failed", "FAILURE"],
    ["lint", "skipped", "SKIPPED"],
    ["deploy", "running", "IN_PROGRESS"],
    ["old", "passed", "SUCCESS"],
  ])
  expect(items[0]).toMatchObject({
    job: "456",
    link: "https://github.com/acme/shop/actions/runs/123/job/456",
    workflow: "CI",
  })
  expect(items[1]).not.toHaveProperty("job")
  expect(items[1]).not.toHaveProperty("workflow")
})

test("a pull request with no checks is an answer, not a failure", () => {
  expect(PullChecks.parse("[]")).toEqual([])
})

test("garbage is not an empty list", () => {
  expect(() => PullChecks.parse("hello")).toThrow()
  expect(() => PullChecks.parse('{"items":[]}')).toThrow()
})

test("the job id comes from its link, and only from an Actions job", () => {
  expect(PullChecks.jobID("https://github.com/acme/shop/actions/runs/123/job/456")).toBe("456")
  expect(PullChecks.jobID("https://github.com/acme/shop/actions/runs/123/job/456?pr=7")).toBe("456")
  expect(PullChecks.jobID("https://github.com/acme/shop/actions/runs/123")).toBeUndefined()
  expect(PullChecks.jobID("https://circleci.com/gh/acme/shop/1")).toBeUndefined()
  expect(PullChecks.jobID(undefined)).toBeUndefined()
})

// A stand-in for GitHub's program, as a shell script.
async function gh(body: string) {
  const file = join(await mkdtemp(join(tmpdir(), "gh-")), "gh")
  await writeFile(file, `#!/bin/sh\n${body}\n`)
  await chmod(file, 0o755)
  return file
}

const folder = () => mkdtemp(join(tmpdir(), "repo-"))

test.skipIf(process.platform === "win32")("it asks for one pull request's checks by repo and number", async () => {
  const directory = await folder()
  const file = await gh(`echo "$@" > "$PWD/asked"; echo '[]'`)

  expect(await PullChecks.list({ directory, gh: file, url: PULL })).toEqual({ access: "ready", items: [] })
  expect((await Bun.file(join(directory, "asked")).text()).trim()).toBe(
    "pr checks 7 -R acme/shop --json name,state,bucket,link,workflow",
  )
})

test.skipIf(process.platform === "win32")("another host's repo is named as gh names it", async () => {
  const directory = await folder()
  const file = await gh(`echo "$@" > "$PWD/asked"; echo '[]'`)

  await PullChecks.list({ directory, gh: file, url: "https://github.example.com/acme/shop/pull/7" })

  expect((await Bun.file(join(directory, "asked")).text()).trim()).toBe(
    "pr checks 7 -R github.example.com/acme/shop --json name,state,bucket,link,workflow",
  )
})

test.skipIf(process.platform === "win32")("a failing check is still an answer", async () => {
  const directory = await folder()
  const file = await gh(`echo '[{"bucket":"fail","link":"","name":"build","state":"FAILURE","workflow":"CI"}]'; exit 1`)

  expect(await PullChecks.list({ directory, gh: file, url: PULL })).toMatchObject({
    access: "ready",
    items: [{ name: "build", state: "failed", word: "FAILURE", workflow: "CI" }],
  })
})

test.skipIf(process.platform === "win32")("no checks said in words is an empty list", async () => {
  const directory = await folder()

  for (const words of [
    `echo "no checks reported on the 'fix' branch" >&2; exit 1`,
    `echo "no checks reported on the 'fix' branch"; exit 1`,
    `echo '[]'`,
  ])
    expect(await PullChecks.list({ directory, gh: await gh(words), url: PULL })).toEqual({
      access: "ready",
      items: [],
    })
})

test.skipIf(process.platform === "win32")("each thing that can be missing has its own word", async () => {
  const directory = await folder()
  const ask = (file: string | null) => PullChecks.list({ directory, gh: file, url: PULL })

  expect(await ask(null)).toEqual({ access: "no_gh", items: [] })
  expect(await ask(await gh("echo 'To get started with GitHub CLI, please run:  gh auth login' >&2; exit 4"))).toEqual({
    access: "signed_out",
    items: [],
  })
  expect(await ask(await gh("echo 'no git remotes found' >&2; exit 1"))).toMatchObject({ access: "no_remote" })
  await expect(ask(await gh("echo 'error connecting to api.github.com' >&2; exit 1"))).rejects.toThrow("connecting")
})

test.skipIf(process.platform === "win32")("a log is the last lines, as plain text", async () => {
  const directory = await folder()
  const file = await gh(`echo "$@" > "$PWD/asked"; seq 1 100`)

  const found = await PullChecks.log({
    directory,
    gh: file,
    link: "https://github.com/acme/shop/actions/runs/123/job/456",
    url: PULL,
  })

  expect(found.access).toBe("ready")
  expect(found.text?.split("\n")).toEqual(Array.from({ length: 40 }, (_, index) => String(61 + index)))
  expect((await Bun.file(join(directory, "asked")).text()).trim()).toBe("run view --job 456 -R acme/shop --log-failed")
})

test.skipIf(process.platform === "win32")("a log ends where it failed, not with the clean-up", async () => {
  const at = "test (linux)\\tUNKNOWN STEP\\t2026-12-10T15:48:47.7679455Z "

  const found = await PullChecks.log({
    directory: await folder(),
    gh: await gh(
      `printf '${at}--- FAIL: TestCart\\n${at}##[error]Process completed with exit code 1.\\n${at}Post job cleanup.\\n'`,
    ),
    link: "https://github.com/acme/shop/actions/runs/123/job/456",
    url: PULL,
  })

  expect(found).toEqual({ access: "ready", text: "--- FAIL: TestCart\nError: Process completed with exit code 1." })
})

test("a check that is not an Actions job has no log, and is not asked about", async () => {
  expect(await PullChecks.log({ gh: null, link: "https://circleci.com/gh/acme/shop/1", url: PULL })).toEqual({
    access: "no_log",
  })
  expect(await PullChecks.log({ gh: null, link: undefined, url: PULL })).toEqual({ access: "no_log" })
})

test.skipIf(process.platform === "win32")("a log that cannot be read says why", async () => {
  const directory = await folder()

  expect(
    await PullChecks.log({
      directory,
      gh: await gh("echo 'HTTP 401: Bad credentials' >&2; exit 1"),
      link: "https://github.com/acme/shop/actions/runs/123/job/456",
      url: PULL,
    }),
  ).toEqual({ access: "signed_out" })
  expect(await PullChecks.log({ directory, gh: null, link: "https://x/job/1", url: PULL })).toEqual({
    access: "no_gh",
  })
})
