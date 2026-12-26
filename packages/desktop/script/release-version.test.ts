import { expect, test } from "bun:test"
import path from "node:path"

// The Version step of .github/workflows/openrho-desktop-build.yml runs this script (both jobs).
const script = path.join(import.meta.dir, "release-version.sh")

const posix = test.skipIf(process.platform === "win32")

async function run(ref: string, input = "") {
  const proc = Bun.spawn(["bash", script], {
    env: { PATH: process.env.PATH ?? "", GITHUB_REF: ref, INPUT_VERSION: input },
    stdout: "pipe",
    stderr: "pipe",
  })

  const [stdout, code] = await Promise.all([new Response(proc.stdout).text(), proc.exited])

  return { stdout: stdout.trim(), code }
}

posix("a v* tag makes a prod build of that version", async () => {
  expect(await run("refs/tags/v2.5.2")).toEqual({ stdout: "OPENRHO_VERSION=2.5.2\nOPENRHO_CHANNEL=latest", code: 0 })
})

posix("a ci/openrho-release-X.Y.Z push and a dispatched version still make prod builds", async () => {
  expect(await run("refs/heads/ci/openrho-release-2.5.1")).toEqual({
    stdout: "OPENRHO_VERSION=2.5.1\nOPENRHO_CHANNEL=latest",
    code: 0,
  })
  expect(await run("refs/heads/main", "3.0.0")).toEqual({
    stdout: "OPENRHO_VERSION=3.0.0\nOPENRHO_CHANNEL=latest",
    code: 0,
  })
})

posix("other refs make a dev preview", async () => {
  for (const ref of ["refs/heads/main", "refs/heads/ci/openrho-desktop-build", "refs/heads/v2.5.2", "refs/tags/V2.5.2"])
    expect(await run(ref)).toEqual({ stdout: "", code: 0 })
})

posix("a v* tag that is not vX.Y.Z fails the build", async () => {
  for (const ref of ["refs/tags/v2.5", "refs/tags/v2.5.2-beta", "refs/tags/vnext"])
    expect((await run(ref)).code).toBe(1)
})
