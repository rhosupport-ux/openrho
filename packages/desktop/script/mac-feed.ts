#!/usr/bin/env bun
import { createHash } from "node:crypto"
import { readdir, readFile, writeFile } from "node:fs/promises"
import path from "node:path"

// mac-feed.ts <dir> <X.Y.Z>: writes <dir>/latest-mac.yml from the signed and notarised app zips in <dir>. An installed
// Mac app asks for this file and downloads the zip, never the disk image (Squirrel.Mac updates from a zip only). It is
// written after signing, because the app's bytes, and with them sha512 and size, change there.
export async function writeMacFeed(dir: string, version: string) {
  const names = (await readdir(dir)).filter((name) => /^openrho-desktop-mac-\w+\.zip$/.test(name)).sort()

  if (names.length === 0) throw new Error(`no openrho-desktop-mac-*.zip in ${dir}`)

  const files = await Promise.all(
    names.map(async (name) => {
      const bytes = await readFile(path.join(dir, name))
      return { url: name, sha512: createHash("sha512").update(bytes).digest("base64"), size: bytes.length }
    }),
  )

  // JSON scalars are valid YAML. The shape is electron-builder's, which the release's feed check also reads.
  const lines = [
    `version: ${JSON.stringify(version)}`,
    "files:",
    ...files.flatMap((file) => [
      `  - url: ${JSON.stringify(file.url)}`,
      `    sha512: ${JSON.stringify(file.sha512)}`,
      `    size: ${file.size}`,
    ]),
    `path: ${JSON.stringify(files[0].url)}`,
    `sha512: ${JSON.stringify(files[0].sha512)}`,
    `releaseDate: ${JSON.stringify(new Date().toISOString())}`,
  ]

  await writeFile(path.join(dir, "latest-mac.yml"), lines.join("\n") + "\n")

  return names
}

if (import.meta.main) {
  const [dir, version] = process.argv.slice(2)

  if (!dir || !/^\d+\.\d+\.\d+$/.test(version ?? "")) throw new Error("usage: mac-feed.ts <dir> <X.Y.Z>")
  console.log(`latest-mac.yml written for ${version} from ${(await writeMacFeed(dir, version)).join(", ")}`)
}
