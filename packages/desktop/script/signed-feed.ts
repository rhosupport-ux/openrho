#!/usr/bin/env bun
import { $ } from "bun"
import { createHash } from "node:crypto"
import { access, readFile, writeFile } from "node:fs/promises"
import path from "node:path"

// signed-feed.ts <dir>: signing the Windows installer changes its bytes after electron-builder wrote latest.yml
// (sha512, size) and the installer's blockmap, and electron-updater rejects an update whose hash does not match.
// Rewrites both from the signed file; the blockmap with .github/release/blockmap.mjs, as upstream's release does.
// A build without a feed (no latest.yml: dev and beta) is left alone. Returns the installers it rewrote.
const blockmapScript = path.resolve(import.meta.dir, "../../../.github/release/blockmap.mjs")

const exists = (file: string) =>
  access(file).then(
    () => true,
    () => false,
  )

export async function refreshFeed(
  dir: string,
  opts = { blockmap: async (file: string) => void (await $`node ${blockmapScript} ${file}`) },
) {
  const feed = path.join(dir, "latest.yml")

  if (!(await exists(feed))) return []

  const facts = new Map<string, { sha512: string; size: number }>()

  const read = async (name: string) => {
    if (!facts.has(name)) {
      const bytes = await readFile(path.join(dir, name)).catch(() => {
        throw new Error(`latest.yml names ${name}, which is not in ${dir}`)
      })

      facts.set(name, { sha512: createHash("sha512").update(bytes).digest("base64"), size: bytes.length })
    }

    return facts.get(name)!
  }

  // electron-builder's latest.yml: `- url: <file>` entries with sha512 and size, then top-level `path` and `sha512`.
  let current: string | undefined
  const lines: string[] = []

  for (const line of (await readFile(feed, "utf8")).split("\n")) {
    const named = line.match(/^\s*(?:- url|path):\s*['"]?([^'"]+?)['"]?\s*$/)

    if (named) current = named[1]
    const field = line.match(/^(\s*)(sha512|size):/)

    if (field && current) {
      const fact = await read(current)
      lines.push(`${field[1]}${field[2]}: ${field[2] === "sha512" ? fact.sha512 : fact.size}`)
      continue
    }

    lines.push(line)
  }

  await writeFile(feed, lines.join("\n"))

  for (const name of facts.keys()) {
    if (await exists(path.join(dir, `${name}.blockmap`))) await opts.blockmap(path.join(dir, name))
  }

  return [...facts.keys()]
}

if (import.meta.main) {
  const dir = process.argv[2]

  if (!dir) throw new Error("usage: signed-feed.ts <dir>")
  const done = await refreshFeed(dir)
  console.log(
    done.length ? `latest.yml rewritten from the signed ${done.join(", ")}` : "no latest.yml: no feed to rewrite",
  )
}
