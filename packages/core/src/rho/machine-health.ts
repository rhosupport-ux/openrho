export * as MachineHealth from "./machine-health.js"

/**
 * How this computer is doing, read at the moment somebody asks and never in the background: processors, memory and the
 * disk the engine keeps its data on.
 */
import { statfs } from "node:fs/promises"
import { cpus } from "node:os"
import { MachineMemory } from "./machine-memory.js"

// A window shorter than this measures noise; one longer than this says nothing about now.
const SHORTEST_MS = 1_000
const LONGEST_MS = 60_000

type Core = { readonly times: { user: number; nice: number; sys: number; irq: number; idle: number } }

/**
 * The share of the time the processors were busy since the ask before, 0 to 1. Nothing on the first ask and after a
 * minute without one, so that no ask ever has to wait for a measurement.
 */
export function meter() {
  let last: { at: number; idle: number; all: number } | undefined
  let share: number | undefined
  return (now: number, cores: ReadonlyArray<Core>) => {
    const idle = cores.reduce((sum, core) => sum + core.times.idle, 0)
    const all = cores.reduce((sum, { times }) => sum + times.user + times.nice + times.sys + times.irq + times.idle, 0)
    if (!last || now - last.at > LONGEST_MS) {
      last = { at: now, idle, all }
      share = undefined
      return share
    }
    if (now - last.at < SHORTEST_MS || all <= last.all) return share
    share = Math.min(1, Math.max(0, 1 - (idle - last.idle) / (all - last.all)))
    last = { at: now, idle, all }
    return share
  }
}

const busy = meter()

/** `folder` is where the engine keeps its data: the disk a person runs out of. A system that cannot say leaves it out. */
export async function read(folder: string) {
  const cores = cpus()
  const share = busy(Date.now(), cores)
  const disk = await statfs(folder).catch(() => undefined)
  return {
    cpu: { cores: cores.length, ...(share === undefined ? {} : { busy: share }) },
    memory: { total: MachineMemory.total(), free: Math.min(MachineMemory.total(), await MachineMemory.available()) },
    ...(disk ? { disk: { total: disk.blocks * disk.bsize, free: disk.bavail * disk.bsize } } : {}),
  }
}
