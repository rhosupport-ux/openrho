import { expect, test } from "bun:test"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

// The CI checksum step (.github/workflows/openrho-desktop-build.yml) runs this script on dist/desktop.
const script = path.join(import.meta.dir, "sha256sums.sh")

const posix = test.skipIf(process.platform === "win32")

async function run(dir: string) {
  const proc = Bun.spawn(["bash", script, dir], { stdout: "pipe", stderr: "pipe" })

  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])

  return { stdout, stderr, code }
}

async function folder(files: Record<string, string>) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "openrho-sums-"))

  for (const [name, body] of Object.entries(files)) await writeFile(path.join(dir, name), body)

  return dir
}

async function sums(dir: string) {
  const text = await readFile(path.join(dir, "SHA256SUMS.txt"), "utf8")

  return text
    .trim()
    .split("\n")
    .map((line) => line.replace(/^[0-9a-f]{64} [ *]/, ""))
    .sort()
}

posix("hashes names with spaces and quotes as whole files", async () => {
  const dir = await folder({
    "OpenRho Setup 2.5.1.exe": "installer",
    'it\'s "quoted".deb': "deb",
    "latest.yml": "feed",
  })

  try {
    const result = await run(dir)

    expect(result.stderr).toBe("")
    expect(result.code).toBe(0)
    expect(await sums(dir)).toEqual(["OpenRho Setup 2.5.1.exe", 'it\'s "quoted".deb', "latest.yml"])

    const check = Bun.spawnSync(["sha256sum", "--strict", "-c", "SHA256SUMS.txt"], { cwd: dir })
    expect(check.exitCode).toBe(0)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

posix("never lists itself, and replaces a stale SHA256SUMS.txt", async () => {
  const dir = await folder({ "a.AppImage": "a", "SHA256SUMS.txt": "0000  gone.exe\n" })

  try {
    expect((await run(dir)).code).toBe(0)
    expect(await sums(dir)).toEqual(["a.AppImage"])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

posix("fails on a folder with nothing to hash instead of hashing stdin", async () => {
  const dir = await folder({})

  try {
    const result = await run(dir)

    expect(result.code).not.toBe(0)
    expect(result.stderr).toContain("no files")
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

posix("ignores subfolders such as the unpacked app", async () => {
  const dir = await folder({ "OpenRho.exe": "x" })
  await Bun.write(path.join(dir, "win-unpacked", "inner.dll"), "y")

  try {
    expect((await run(dir)).code).toBe(0)
    expect(await sums(dir)).toEqual(["OpenRho.exe"])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
