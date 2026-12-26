import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { refreshFeed } from "./signed-feed"

// The Windows leg of .github/workflows/openrho-desktop-build.yml signs the installer after electron-builder wrote
// latest.yml, so the feed must be rewritten from the signed bytes or electron-updater rejects the update.
const installer = "openrho-desktop-win-x64.exe"

const packed = (sha512: string, size: number) =>
  [
    "version: 2.5.1",
    "files:",
    `  - url: ${installer}`,
    `    sha512: ${sha512}`,
    `    size: ${size}`,
    `path: ${installer}`,
    `sha512: ${sha512}`,
    "releaseDate: '2026-12-16T08:40:00.000Z'",
    "",
  ].join("\n")

async function folder(files: Record<string, string>) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "openrho-feed-"))

  for (const [name, body] of Object.entries(files)) await writeFile(path.join(dir, name), body)

  return dir
}

test("latest.yml gets the signed installer's sha512 and size, everything else unchanged", async () => {
  const signed = "MZ unsigned bytes + an Authenticode signature"
  const dir = await folder({ [installer]: signed, "latest.yml": packed("b2xk", 18) })

  try {
    expect(await refreshFeed(dir, { blockmap: async () => {} })).toEqual([installer])

    const sha512 = createHash("sha512").update(signed).digest("base64")
    expect(await readFile(path.join(dir, "latest.yml"), "utf8")).toBe(packed(sha512, Buffer.byteLength(signed)))
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("the installer's blockmap is rebuilt when the build shipped one", async () => {
  const dir = await folder({
    [installer]: "signed",
    [`${installer}.blockmap`]: "stale",
    "latest.yml": packed("b2xk", 3),
  })

  const rebuilt: string[] = []

  try {
    await refreshFeed(dir, { blockmap: async (file) => void rebuilt.push(path.basename(file)) })
    expect(rebuilt).toEqual([installer])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("a build without a feed is left alone", async () => {
  const dir = await folder({ [installer]: "signed" })

  try {
    expect(await refreshFeed(dir, { blockmap: async () => {} })).toEqual([])
    expect(await readdir(dir)).toEqual([installer])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("a feed naming an installer that is not there fails", async () => {
  const dir = await folder({ "latest.yml": packed("b2xk", 3) })

  try {
    await expect(refreshFeed(dir, { blockmap: async () => {} })).rejects.toThrow(installer)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
