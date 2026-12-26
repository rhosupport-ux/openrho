export * as MemoryDiskMeasure from "./memory-disk-measure.js"

/**
 * How much room this computer has: memory it can really give out, the disk OpenRho keeps its things on, what one
 * folder takes, and what one process holds. One small file so the notice that runs when memory runs low and the
 * Memory and disk page read the same numbers.
 */
import { spawn } from "node:child_process"
import { readdir, readFile, rm, stat, statfs } from "node:fs/promises"
import { freemem, totalmem } from "node:os"
import path from "node:path"

export type Space = { readonly total: number; readonly free: number }
export type Sized = { readonly bytes: number; readonly unreadable: number }

/**
 * Windows refuses paths over 260 characters unless they say so up front; every read and removal here goes through
 * this, and the paths it returns still join and compare like the ones a person sees.
 */
export function native(target: string) {
  if (process.platform !== "win32") return target
  if (target.startsWith("\\\\?\\")) return target
  const resolved = path.resolve(target)
  return resolved.startsWith("\\\\") ? `\\\\?\\UNC\\${resolved.slice(2)}` : `\\\\?\\${resolved}`
}

/** This computer's memory: what it has, and what it can really give out now. */
export async function memory(): Promise<Space> {
  const total = totalmem()
  const free = await available()

  return { total, free: Math.min(total, Math.max(0, Math.round(free))) }
}

/**
 * Linux reports what a program can still ask for, which is less than what is free. macOS counts the pages it can take
 * back as free too. Windows already means free physical memory by its free memory.
 */
async function available() {
  if (process.platform === "linux") return (await memAvailable()) ?? freemem()
  if (process.platform === "darwin") return (await macFree()) ?? freemem()

  return freemem()
}

async function memAvailable() {
  const text = await readFile("/proc/meminfo", "utf8").catch(() => undefined)
  const kilobytes = text ? /^MemAvailable:\s+(\d+)\s*kB$/m.exec(text)?.[1] : undefined

  return kilobytes === undefined ? undefined : Number(kilobytes) * 1024
}

async function macFree() {
  const text = await run("vm_stat", [])
  if (!text) return undefined
  const page = Number(/page size of (\d+) bytes/.exec(text)?.[1] ?? 0)
  if (!page) return undefined
  const pages = ["Pages free", "Pages inactive", "Pages purgeable"].map((name) =>
    Number(new RegExp(`^${name}:\\s+(\\d+)\\.`, "m").exec(text)?.[1] ?? 0),
  )

  return pages.reduce((all, count) => all + count, 0) * page
}

/** The disk a folder is on: what it holds and what is free on it. */
export async function disk(target: string): Promise<Space | undefined> {
  const found = await statfs(target).catch(() => undefined)
  if (!found) return undefined
  const total = found.blocks * found.bsize
  const free = found.bavail * found.bsize
  if (!Number.isFinite(total) || total <= 0) return undefined

  return { total, free: Math.max(0, free) }
}

/** What a folder takes, counting everything under it. A folder it cannot read is counted, not thrown away. */
export async function size(target: string): Promise<Sized> {
  return walk(target, () => true)
}

/** The newest time anything was written in a folder, skipping the folders named here. */
export async function newestWrite(target: string, skip: ReadonlySet<string>) {
  let newest = 0
  let unreadable = 0
  const queue = [target]

  while (queue.length) {
    const directory = queue.pop()!
    const entries = await readdir(native(directory), { withFileTypes: true }).catch(() => undefined)
    if (!entries) {
      unreadable++
      continue
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink() || skip.has(entry.name)) continue
      if (entry.isDirectory()) {
        queue.push(path.join(directory, entry.name))
        continue
      }
      const info = await stat(native(path.join(directory, entry.name))).catch(() => undefined)
      if (!info) {
        unreadable++
        continue
      }
      newest = Math.max(newest, info.mtimeMs)
    }
  }

  return { newest, unreadable }
}

async function walk(target: string, keep: (name: string) => boolean): Promise<Sized> {
  let bytes = 0
  let unreadable = 0
  const queue = [target]

  while (queue.length) {
    const directory = queue.pop()!
    const entries = await readdir(native(directory), { withFileTypes: true }).catch(() => undefined)
    if (!entries) {
      unreadable++
      continue
    }
    for (const entry of entries) {
      // A link is not followed: it may point anywhere, and counting it twice would lie about the room.
      if (entry.isSymbolicLink()) continue
      if (entry.isDirectory()) {
        if (keep(entry.name)) queue.push(path.join(directory, entry.name))
        continue
      }
      const info = await stat(native(path.join(directory, entry.name))).catch(() => undefined)
      if (!info) {
        unreadable++
        continue
      }
      bytes += info.size
    }
  }

  return { bytes, unreadable }
}

/** What each of these processes holds right now, in bytes. One that ended meanwhile is left out. */
export async function processBytes(pids: readonly number[]) {
  const wanted = [...new Set(pids.filter((pid) => Number.isInteger(pid) && pid > 0))]
  if (!wanted.length) return []

  const found = process.platform === "win32" ? await windowsBytes(wanted) : await posixBytes(wanted)

  return wanted.flatMap((pid) => {
    const bytes = found.get(pid)
    return bytes === undefined ? [] : [{ pid, bytes }]
  })
}

async function posixBytes(pids: readonly number[]) {
  const text = await run("ps", ["-o", "pid=,rss=", "-p", pids.join(",")])
  const found = new Map<number, number>()
  for (const line of text.split("\n")) {
    const [pid, kilobytes] = line.trim().split(/\s+/)
    if (!pid || !kilobytes) continue
    found.set(Number(pid), Number(kilobytes) * 1024)
  }

  return found
}

async function windowsBytes(pids: readonly number[]) {
  const script = `Get-Process -Id ${pids.join(",")} -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Id) $($_.WorkingSet64)" }`
  const text = await run("powershell", ["-NoProfile", "-NonInteractive", "-Command", script])
  const found = new Map<number, number>()
  for (const line of text.split(/\r?\n/)) {
    const [pid, bytes] = line.trim().split(/\s+/)
    if (!pid || !bytes) continue
    found.set(Number(pid), Number(bytes))
  }

  return found
}

/** Empties a folder and says how much that freed. The folder itself stays. */
export async function clear(target: string): Promise<Sized> {
  const entries = await readdir(native(target), { withFileTypes: true }).catch(() => undefined)
  if (!entries) return { bytes: 0, unreadable: 1 }
  let bytes = 0
  let unreadable = 0

  for (const entry of entries) {
    const whole = path.join(target, entry.name)
    if (entry.isSymbolicLink()) continue
    const measured = entry.isDirectory() ? await size(whole) : await one(whole)
    bytes += measured.bytes
    unreadable += measured.unreadable
    const removed = await rm(native(whole), { recursive: true, force: true }).then(
      () => true,
      () => false,
    )
    if (!removed) unreadable++
  }

  return { bytes, unreadable }
}

async function one(target: string): Promise<Sized> {
  const info = await stat(native(target)).catch(() => undefined)

  return info ? { bytes: info.size, unreadable: 0 } : { bytes: 0, unreadable: 1 }
}

/** Runs a small command and answers what it said; nothing when it is not there or says nothing in time. */
function run(command: string, args: readonly string[]) {
  return new Promise<string>((resolve) => {
    const child = spawn(command, [...args], { stdio: ["ignore", "pipe", "ignore"], windowsHide: true })
    const parts: Buffer[] = []
    const done = setTimeout(() => {
      child.kill()
      resolve("")
    }, 10_000)
    child.stdout.on("data", (part: Buffer) => parts.push(part))
    child.once("error", () => {
      clearTimeout(done)
      resolve("")
    })
    child.once("close", () => {
      clearTimeout(done)
      resolve(Buffer.concat(parts).toString("utf8"))
    })
  })
}
