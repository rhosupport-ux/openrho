export * as CommandLife from "./command-life.js"

/**
 * What a command that says nothing is doing: whether it and everything it started use the processor or move data, and
 * whether one of them serves others, as a dev server, a tunnel or a local database does. Where the system does not
 * tell, or refuses to for one of them, the answer is `undefined`, never a guess: a command is ended because of it.
 *
 * What it cannot see: macOS has no cheap count of the bytes a program moved, and Windows does not list who listens on a
 * named pipe.
 */
import { execFile } from "node:child_process"
import { readFile, readdir, readlink } from "node:fs/promises"
import { promisify } from "node:util"

export type Life = {
  /** Processor time the command's programs have used, in milliseconds. */
  readonly cpu: number
  /** Read and written by all of them so far; 0 where the system does not count it. */
  readonly bytes: number
  /** One of them listens on a port or on a socket in the file system. */
  readonly serves: boolean
  /** Which programs there are. A loop that looks for something every minute starts new ones; a hung connection never. */
  readonly programs: string
  /**
   * All that is left is a `sleep`, or PowerShell alone, which sleeps by itself: a loop between two looks, or a delayed
   * start. A hung connection is always a program of its own.
   */
  readonly waits: boolean
}

/**
 * Programs that have their work done where this family does not show it: a container's port and processor time belong
 * to docker's own service, what runs under WSL is in no list of Windows, and what sudo starts keeps its ports to itself.
 */
const ELSEWHERE = /^(docker|docker-compose|com\.docker\..+|podman|podman-compose|nerdctl|wsl|wslhost|sudo|doas)$/
const SLEEPS = /^(sleep|pwsh|powershell)$/
/** The window Windows gives every program of a console, open or not. */
const CONSOLE = /^conhost$/

/** `C:\tools\Docker.exe` and `/usr/bin/docker` are both docker. */
const program = (name: string) => (name.trim().split(/[\\/]/).at(-1) ?? "").toLowerCase().replace(/\.exe$/, "")

export type Program = {
  readonly pid: number
  readonly parent: number
  /** The process group, which a program keeps when its parent has gone. Windows has none. */
  readonly group?: number
  readonly cpu: number
  readonly bytes?: number
  readonly name: string
}

const run = promisify(execFile)
const OPTIONS = { windowsHide: true, timeout: 20_000, maxBuffer: 16 * 1024 * 1024 }
/** The kernel counts processor time for programs in hundredths of a second on every Linux it runs on. */
const TICK_MS = 10

/** The command's own programs: its shell, all that has it as a parent, and all of its process group. */
export function family(programs: readonly Program[], pid: number) {
  const found = new Set(programs.filter((item) => item.pid === pid || item.group === pid).map((item) => item.pid))
  const grow = (): Set<number> => {
    const more = programs.filter((item) => !found.has(item.pid) && found.has(item.parent))
    if (more.length === 0) return found
    more.forEach((item) => found.add(item.pid))
    return grow()
  }
  return grow()
}

export async function look(pid: number, system: NodeJS.Platform = process.platform): Promise<Life | undefined> {
  if (system === "linux") return linux(pid).catch(() => undefined)
  if (system === "darwin") return mac(pid).catch(() => undefined)
  if (system === "win32") return windows(pid).catch(() => undefined)
  return undefined
}

export function life(
  programs: readonly Program[],
  pid: number,
  listens: (own: ReadonlySet<number>) => boolean,
): Life | undefined {
  if (!programs.some((item) => item.pid === pid)) return undefined
  const own = family(programs, pid)
  const members = programs.filter((item) => own.has(item.pid))
  if (members.some((item) => ELSEWHERE.test(program(item.name)))) return undefined
  const working = members.filter((item) => !CONSOLE.test(program(item.name)))
  const last = working.filter((item) => !working.some((other) => other.parent === item.pid))
  return {
    cpu: members.reduce((sum, item) => sum + item.cpu, 0),
    bytes: members.reduce((sum, item) => sum + (item.bytes ?? 0), 0),
    serves: listens(own),
    programs: [...own].toSorted((left, right) => left - right).join(" "),
    waits: last.every((item) => SLEEPS.test(program(item.name))),
  }
}

async function linux(pid: number) {
  const programs = (
    await Promise.all(
      (await readdir("/proc"))
        .filter((entry) => /^\d+$/.test(entry))
        .map((entry) => readFile(`/proc/${entry}/stat`, "utf8").catch(() => "")),
    )
  ).flatMap((stat) => linuxProgram(stat) ?? [])
  const own = [...family(programs, pid)]
  const tells = await Promise.all(own.map(linuxTells))
  if (tells.includes(undefined)) return undefined
  return life(
    programs.map((item) => ({ ...item, bytes: tells[own.indexOf(item.pid)]?.bytes ?? 0 })),
    pid,
    () => tells.some((item) => item?.serves),
  )
}

/** Every program of the command runs in the network of this computer, or in one of its own, listed under itself. */
async function linuxTells(pid: number) {
  try {
    const [io, files, ...tables] = await Promise.all([
      readFile(`/proc/${pid}/io`, "utf8"),
      readdir(`/proc/${pid}/fd`),
      ...["tcp", "tcp6", "udp", "udp6", "unix"].map((name) =>
        // A system without IPv6 has no table for it.
        readFile(`/proc/${pid}/net/${name}`, "utf8").catch((error: NodeJS.ErrnoException) => {
          if (error.code === "ENOENT") return ""
          throw error
        }),
      ),
    ])
    const serving = new Set([
      ...tables.slice(0, 2).flatMap((table) => linuxSockets(table, "0A")),
      ...tables.slice(2, 4).flatMap((table) => linuxSockets(table, "07")),
      ...linuxUnixSockets(tables[4]),
    ])
    const links = await Promise.all(
      // A file it closed a moment ago.
      files.map((file) => readlink(`/proc/${pid}/fd/${file}`).catch(() => "")),
    )
    return {
      bytes: Number(/^rchar: (\d+)$/m.exec(io)?.[1]) + Number(/^wchar: (\d+)$/m.exec(io)?.[1]),
      serves: links.some((link) => serving.has(/^socket:\[(\d+)\]$/.exec(link)?.[1] ?? "")),
    }
  } catch {
    // It ended a moment ago, or waits only for its parent to see that it did. Any other refusal hides what it does.
    const state = await readFile(`/proc/${pid}/stat`, "utf8").then(
      (stat) => stat.slice(stat.lastIndexOf(")") + 2)[0],
      () => "X",
    )
    return state === "Z" || state === "X" ? { bytes: 0, serves: false } : undefined
  }
}

/** One line of /proc/<pid>/stat. The name in brackets may hold spaces and brackets of its own. */
export function linuxProgram(stat: string): Program | undefined {
  const pid = Number.parseInt(stat, 10)
  const fields = stat
    .slice(stat.lastIndexOf(")") + 1)
    .trim()
    .split(" ")
  if (!Number.isInteger(pid) || fields.length < 13) return undefined
  return {
    pid,
    parent: Number(fields[1]),
    group: Number(fields[2]),
    cpu: (Number(fields[11]) + Number(fields[12])) * TICK_MS,
    name: stat.slice(stat.indexOf("(") + 1, stat.lastIndexOf(")")),
  }
}

/**
 * The sockets in a state, by the number their owner's open files name: 0A listens, and 07 is a UDP socket that takes
 * from anybody.
 */
export function linuxSockets(table: string, state: "0A" | "07") {
  return table.split("\n").flatMap((line) => {
    const fields = line.trim().split(/\s+/)
    return fields[3] === state && fields[9] ? [fields[9]] : []
  })
}

/** The sockets in the file system that listen, which is a flag there. */
export function linuxUnixSockets(table: string) {
  return table.split("\n").flatMap((line) => {
    const fields = line.trim().split(/\s+/)
    return fields[3] === "00010000" && fields[6] ? [fields[6]] : []
  })
}

async function mac(pid: number) {
  const table = await run("ps", ["-axo", "pid=,ppid=,pgid=,time=,comm="], OPTIONS)
  const programs = macPrograms(table.stdout)
  const own = [...family(programs, pid)]
  // It ends with 1 when one of them has just gone, and then prints what it found.
  const files = await run("lsof", ["-nP", "-a", "-p", own.join(","), "-FpftPTn"], OPTIONS).catch(
    (error: { code?: unknown; stdout?: string }) => (error.code === 1 ? { stdout: error.stdout ?? "" } : undefined),
  )
  const serving = files && macServing(files.stdout, own)
  return serving && life(programs, pid, () => serving.length > 0)
}

/**
 * Which programs listen, take UDP from anybody, or have a socket in the file system, which only a server gives a path.
 * `undefined` when one of them shows no open file at all: it belongs to somebody else.
 */
export function macServing(text: string, own: readonly number[]) {
  const programs = new Map(
    text
      .split(/^p(?=\d+$)/m)
      .slice(1)
      .map((block) => [Number.parseInt(block, 10), block.split(/^f/m).slice(1)] as const),
  )
  if (own.some((pid) => !programs.get(pid)?.some((file) => /^\d/.test(file)))) return undefined
  return own.filter((pid) =>
    programs
      .get(pid)
      ?.some(
        (file) =>
          /^TST=LISTEN$/m.test(file) ||
          (/^PUDP$/m.test(file) && !/^n.*->/m.test(file)) ||
          (/^tunix$/m.test(file) && /^n\//m.test(file)),
      ),
  )
}

/** `ps` writes processor time as minutes:seconds.hundredths, with hours or days before it for an old program. */
export function macPrograms(text: string) {
  return text.split("\n").flatMap((line): Program[] => {
    const [, pid, parent, group, days, hours, minutes, seconds, name] =
      /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(?:(\d+)-)?(?:(\d+):)?(\d+):(\d+(?:\.\d+)?)\s+(.+)$/.exec(line) ?? []
    if (!pid) return []
    const time = ((Number(days ?? 0) * 24 + Number(hours ?? 0)) * 60 + Number(minutes)) * 60 + Number(seconds)
    return [
      {
        pid: Number(pid),
        parent: Number(parent),
        group: Number(group),
        cpu: Math.round(time * 1000),
        name: name.trim(),
      },
    ]
  })
}

async function windows(pid: number) {
  const { stdout } = await run(
    "powershell",
    [
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      // The state's name is translated in netstat, so the ports are asked for by their state. Asking for all of them
      // first makes a refusal an error instead of "nothing listens".
      "$ErrorActionPreference='Stop'; Get-CimInstance Win32_Process | ForEach-Object { 'P {0} {1} {2} {3} {4}' -f $_.ProcessId,$_.ParentProcessId,($_.KernelModeTime+$_.UserModeTime),($_.ReadTransferCount+$_.WriteTransferCount+$_.OtherTransferCount),$_.Name }; Get-NetTCPConnection | Where-Object { $_.State -eq 'Listen' } | ForEach-Object { 'L {0}' -f $_.OwningProcess }; Get-NetUDPEndpoint | ForEach-Object { 'L {0}' -f $_.OwningProcess }; 'END'",
    ],
    OPTIONS,
  )
  const table = windowsTable(stdout)
  return table && life(table.programs, pid, (own) => table.listening.some((owner) => own.has(owner)))
}

/** Programs (P) and owners of a listening or an UDP port (L); without the last line the list was cut and says nothing. */
export function windowsTable(text: string) {
  const lines = text.split("\n").map((line) => line.trim())
  if (!lines.includes("END")) return undefined
  return {
    programs: lines.flatMap((line): Program[] => {
      const [, pid, parent, time, bytes, name] = /^P (\d+) (\d+) (\d+) (\d+) (.+)$/.exec(line) ?? []
      // Counted in steps of 100 nanoseconds.
      return pid
        ? [
            {
              pid: Number(pid),
              parent: Number(parent),
              cpu: Math.round(Number(time) / 10_000),
              bytes: Number(bytes),
              name,
            },
          ]
        : []
    }),
    listening: lines.flatMap((line) => {
      const owner = /^L (\d+)$/.exec(line)?.[1]
      return owner ? [Number(owner)] : []
    }),
  }
}
