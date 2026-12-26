export * as MemoryFolders from "./folders.js"

import { execFile } from "node:child_process"
import { existsSync } from "node:fs"
import { readFile, realpath, stat } from "node:fs/promises"
import { homedir } from "node:os"
import { basename, join, parse, sep } from "node:path"
import type { File } from "./contract.js"
import type { Store } from "./store.bun.js"

/** A bigger file is data or a build result, not something a person wrote. */
const LARGEST = 512 * 1024
/** One write holds the engine up while it lasts, so it takes only this much text at a time. */
const STEP = 64 * 1024
// ripgrep leaves out hidden files and what .gitignore names; these are never for reading either.
const SKIP = [
  "*.pem",
  "*.key",
  "*.p12",
  "*.pfx",
  "*.kdbx",
  "id_rsa*",
  "id_ed25519*",
  "*.min.js",
  "*.map",
  "*.lock",
  "node_modules",
]

/** Why a folder cannot be added, or its real path. */
export async function check(
  folder: string,
): Promise<{ path: string; name: string; repo: boolean } | "missing" | "too_big"> {
  const path = await realpath(folder).catch(() => undefined)
  if (!path || !(await stat(path)).isDirectory()) return "missing"
  // The whole disk or the whole home folder would take in everything, private things too.
  const home = await realpath(homedir()).catch(() => homedir())
  if (path === parse(path).root || home === path || home.startsWith(path + sep)) return "too_big"
  return { path, name: basename(path), repo: existsSync(join(path, ".git")) }
}

function names(rg: string, folder: string) {
  const args = [
    "--no-config",
    "--files",
    "--null",
    "--no-messages",
    ...SKIP.flatMap((glob) => ["--glob", `!${glob}`]),
    "--",
    ".",
  ]
  return new Promise<string[]>((resolve, reject) => {
    execFile(rg, args, { cwd: folder, maxBuffer: 512 * 1024 * 1024, windowsHide: true }, (error, stdout) => {
      // 1: no file at all. 2: some could not be read; the others count.
      if (error && error.code !== 1 && error.code !== 2) return reject(error)
      resolve(
        stdout
          .split("\0")
          .filter(Boolean)
          .map((name) => name.replaceAll("\\", "/").replace(/^\.\//, "")),
      )
    })
  })
}

async function words(file: string) {
  const bytes = await readFile(file)
  if (bytes.includes(0)) return ""
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes)
  } catch {
    return ""
  }
}

/**
 * Reads what is new or changed in a folder. Nothing is written into it. Returns "missing" when the folder is not there
 * now (a drive that is not plugged in): what was read before stays.
 */
export async function read(store: Store, rg: string, folder: string): Promise<"ready" | "missing" | "stopped"> {
  if (!existsSync(folder)) return "missing"
  try {
    return await update(store, rg, folder).catch((error) => {
      if (!/SQLITE_(CORRUPT|NOTADB)/.test(String(error?.code))) throw error
      store.reset(folder)
      return update(store, rg, folder)
    })
  } finally {
    // Taken out while it was read.
    store.clear()
  }
}

async function update(store: Store, rg: string, folder: string) {
  const known = store.fileStamps(folder)
  const listed = await names(rg, folder)
  const files: { path: string; stamp: string; at: number }[] = []
  for (const path of listed) {
    const info = await stat(join(folder, path)).catch(() => undefined)
    if (!info?.isFile() || info.size > LARGEST) continue
    files.push({ path, stamp: `${info.mtimeMs}:${info.size}`, at: info.mtimeMs })
  }
  // Gone while it was listed: an empty list would throw away everything that was read.
  if (!existsSync(folder)) return "missing"
  const present = new Set(files.map((file) => file.path))
  const gone = [...known.keys()].filter((path) => !present.has(path))
  const changed = files.filter((file) => known.get(file.path) !== file.stamp)
  let done = files.length - changed.length
  if (!store.putFiles(folder, [], gone, { files: files.length, done, readAt: null })) return "stopped"

  let batch: File[] = []
  let size = 0
  const write = () => {
    done += batch.length
    const going = store.putFiles(folder, batch, [], { files: files.length, done, readAt: null })
    batch = []
    size = 0
    return going
  }
  for (const file of changed) {
    const text = await words(join(folder, file.path)).catch(() => "")
    batch.push({ ...file, text })
    size += text.length
    if ((size >= STEP || batch.length === 50) && !write()) return "stopped"
  }
  if (!write()) return "stopped"

  if (!store.putFiles(folder, [], [], { files: files.length, done, readAt: Date.now() })) return "stopped"
  if (gone.length || changed.some((file) => known.has(file.path)))
    while (store.tidy(folder)) await new Promise((resolve) => setTimeout(resolve, 5))
  return "ready"
}
