import { describe, expect, test } from "bun:test"
import { spawn } from "node:child_process"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { CommandLife } from "@openrho/core/rho/command-life"

describe("a command's own programs", () => {
  const one = (pid: number, parent: number, group?: number) => ({
    pid,
    parent,
    cpu: 0,
    name: "sh",
    ...(group ? { group } : {}),
  })

  test("are its children, their children, and those whose parent has gone but whose group stayed", () => {
    const programs = [one(10, 1, 10), one(11, 10, 10), one(12, 11, 12), one(13, 1, 10), one(20, 1, 20), one(1, 0, 1)]
    expect([...CommandLife.family(programs, 10)].toSorted()).toEqual([10, 11, 12, 13])
  })
})

describe("what a family tells", () => {
  const tells = (...names: readonly string[]) =>
    CommandLife.life(
      names.map((name, index) => ({ pid: 10 + index, parent: 9 + index, cpu: 5, name })),
      10,
      () => false,
    )

  test("a hung connection does nothing, a loop only sleeps", () => {
    expect(tells("bash", "ssh")).toEqual({ cpu: 10, bytes: 0, serves: false, programs: "10 11", waits: false })
    expect(tells("bash", "/usr/bin/sleep")?.waits).toBe(true)
    expect(tells("bash.exe", "C:\\Program Files\\Git\\usr\\bin\\sleep.exe")?.waits).toBe(true)
  })

  test("Windows: a loop in PowerShell sleeps inside it, and its console window does not count", () => {
    const own = (...rest: readonly string[]) =>
      CommandLife.life(
        ["powershell.exe", ...rest].map((name, index) => ({ pid: 10 + index, parent: index ? 10 : 1, cpu: 0, name })),
        10,
        () => false,
      )
    expect(own("conhost.exe")?.waits).toBe(true)
    expect(own("conhost.exe", "ssh.exe")?.waits).toBe(false)
  })

  test.each([
    "docker",
    "com.docker.cli",
    "docker-compose",
    "podman",
    "/usr/local/bin/docker",
    "wsl.exe",
    "Docker.EXE",
    "sudo",
  ])("nothing about %s, whose work is elsewhere", (name) => {
    expect(tells("bash", name)).toBeUndefined()
  })
})

describe("what each system says", () => {
  test("Linux: a name with spaces and brackets, and time in both modes", () => {
    const stat = "77 (a ) b (c) S 5 70 70 0 -1 4194304 1 2 3 4 150 50 0 0 20 0 1 0 100 200 300"
    expect(CommandLife.linuxProgram(stat)).toEqual({ pid: 77, parent: 5, group: 70, cpu: 2000, name: "a ) b (c" })
    expect(CommandLife.linuxProgram("")).toBeUndefined()
  })

  test("Linux: only the sockets that listen", () => {
    const table = [
      "  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode",
      "   0: 0100007F:1F90 00000000:0000 0A 00000000:00000000 00:00000000 00000000  1000        0 4242 1 0 100 0 0 10 0",
      "   1: 0100007F:1F91 0100007F:0016 01 00000000:00000000 00:00000000 00000000  1000        0 4343 1 0 100 0 0 10 0",
    ].join("\n")
    expect(CommandLife.linuxSockets(table, "0A")).toEqual(["4242"])
  })

  test("Linux: a UDP socket open to anybody, and a listener in the file system", () => {
    const udp = [
      "  10: 00000000:14E9 00000000:0000 07 00000000:00000000 00:00000000 00000000  1000        0 51 2 0 0",
      "  11: 0100007F:9C40 0100007F:0035 01 00000000:00000000 00:00000000 00000000  1000        0 52 2 0 0",
    ].join("\n")
    expect(CommandLife.linuxSockets(udp, "07")).toEqual(["51"])
    const unix = [
      "Num       RefCount Protocol Flags    Type St Inode Path",
      "0000000000000000: 00000002 00000000 00010000 0001 01 61 /run/db.sock",
      "0000000000000000: 00000003 00000000 00000000 0001 03 62 /run/db.sock",
    ].join("\n")
    expect(CommandLife.linuxUnixSockets(unix)).toEqual(["61"])
  })

  test("macOS: who serves, and nothing when one of them is hidden", () => {
    const files = (pid: number, ...of: readonly string[]) => [`p${pid}`, "fcwd", "tDIR", "n/", ...of].join("\n")
    const quiet = files(
      10,
      "f0",
      "tCHR",
      "n/dev/null",
      "f3",
      "tIPv4",
      "PTCP",
      "n1.1.1.1:5->2.2.2.2:22",
      "TST=ESTABLISHED",
    )
    const text = [
      quiet,
      files(11, "f4", "tIPv4", "PTCP", "n*:80", "TST=LISTEN"),
      files(12, "f4", "tIPv4", "PUDP", "n*:5353"),
      files(13, "f4", "tIPv4", "PUDP", "n1.1.1.1:5->1.1.1.1:53"),
      files(14, "f4", "tunix", "n/tmp/db.sock"),
      files(15, "f4", "tunix", "n->0x1234"),
    ].join("\n")
    expect(CommandLife.macServing(text, [10, 11, 12, 13, 14, 15])).toEqual([11, 12, 14])
    expect(CommandLife.macServing(quiet, [10, 11])).toBeUndefined()
    expect(CommandLife.macServing(files(10), [10])).toBeUndefined()
  })

  test("macOS: minutes, hours and days", () => {
    const text =
      "  10     1    10   0:01.50 /bin/sh\n  11    10    10   1:02:03.00 /Applications/My App/tool\n  12    10    10 2-00:00:01.00 sleep\nnonsense\n"
    expect(CommandLife.macPrograms(text)).toEqual([
      { pid: 10, parent: 1, group: 10, cpu: 1_500, name: "/bin/sh" },
      { pid: 11, parent: 10, group: 10, cpu: 3_723_000, name: "/Applications/My App/tool" },
      { pid: 12, parent: 10, group: 10, cpu: 172_801_000, name: "sleep" },
    ])
  })

  test("Windows: programs and listeners, and nothing at all from a list that was cut", () => {
    const text = "P 10 1 15000000 700 System Idle Process\r\nP 11 10 0 0 wsl.exe\r\nL 11\r\n"
    expect(CommandLife.windowsTable(`${text}END\r\n`)).toEqual({
      programs: [
        { pid: 10, parent: 1, cpu: 1_500, bytes: 700, name: "System Idle Process" },
        { pid: 11, parent: 10, cpu: 0, bytes: 0, name: "wsl.exe" },
      ],
      listening: [11],
    })
    expect(CommandLife.windowsTable(text)).toBeUndefined()
  })
})

describe("this computer", () => {
  const started = (script: string) => {
    const child = spawn(process.execPath, ["-e", script], { stdio: ["ignore", "pipe", "ignore"] })
    return new Promise<{ pid: number; stop: () => void }>((resolve, reject) => {
      child.once("error", reject)
      child.stdout.once("data", () => resolve({ pid: child.pid!, stop: () => void child.kill("SIGKILL") }))
    })
  }

  test("tells a server from a program that only waits, and says nothing about one that is not there", async () => {
    const server = await started("Bun.serve({ port: 0, fetch: () => new Response() }); console.log(1)")
    const waiting = await started("setInterval(() => {}, 1e6); console.log(1)")
    const answers = await Promise.all([CommandLife.look(server.pid), CommandLife.look(waiting.pid)]).finally(() => {
      server.stop()
      waiting.stop()
    })
    expect(answers.map((life) => life?.serves)).toEqual([true, false])
    expect(await CommandLife.look(2 ** 30)).toBeUndefined()
  }, 60_000)

  test.skipIf(process.platform !== "linux")(
    "counts what is moved, and sees a server on a socket in the file system and one on UDP",
    async () => {
      const folder = await mkdtemp(path.join(tmpdir(), "command-life-"))
      const programs = await Promise.all([
        started(
          `require("net").createServer().listen(${JSON.stringify(path.join(folder, "s"))}, () => console.log(1))`,
        ),
        started('const s = require("dgram").createSocket("udp4"); s.bind(0, "127.0.0.1", () => console.log(1))'),
        started(
          'const fs = require("fs"); const f = fs.openSync("/dev/null", "w"); setInterval(() => fs.writeSync(f, Buffer.alloc(1e6)), 20); console.log(1)',
        ),
      ])
      const [unix, udp, before] = await Promise.all(programs.map((item) => CommandLife.look(item.pid)))
      await Bun.sleep(500)
      const after = await CommandLife.look(programs[2].pid)
      programs.forEach((item) => item.stop())
      await rm(folder, { recursive: true })
      expect([unix?.serves, udp?.serves, after?.serves]).toEqual([true, true, false])
      expect(after!.bytes - before!.bytes).toBeGreaterThan(1e6)
    },
    60_000,
  )

  test.skipIf(process.platform === "win32")(
    "a loop that waits for something is seen as one",
    async () => {
      const loop = spawn("/bin/sh", ["-c", "while :; do sleep 0.2; done"], { stdio: "ignore", detached: true })
      const looks: (CommandLife.Life | undefined)[] = []
      for (let turn = 0; turn < 20 && new Set(looks.map((life) => life?.programs)).size < 2; turn++) {
        await Bun.sleep(150)
        looks.push(await CommandLife.look(loop.pid!))
      }
      process.kill(-loop.pid!, "SIGKILL")
      expect(looks.some((life) => life?.waits)).toBe(true)
      expect(new Set(looks.map((life) => life?.programs)).size).toBeGreaterThan(1)
    },
    60_000,
  )
})
