import { afterAll, describe, expect, test } from "bun:test"
import { LocalRunnerProgram } from "@openrho/core/rho/local-runner-program"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

const root = mkdtempSync(join(tmpdir(), "runner-program-"))
const files = new Map<string, Uint8Array>()
const ranges: (string | null)[] = []

const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const body = files.get(new URL(request.url).pathname.slice(1))
    if (!body) return new Response("no", { status: 404 })
    const range = request.headers.get("range")
    ranges.push(range)
    if (!range) return new Response(body)
    return new Response(body.slice(Number(/bytes=(\d+)-/.exec(range)![1])), { status: 206 })
  },
})

afterAll(() => {
  server.stop(true)
  rmSync(root, { recursive: true, force: true })
})

const from = `http://127.0.0.1:${server.port}`
const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex")
const pin = (name: string, bytes: Uint8Array) => ({ name, bytes: bytes.length, sha256: sha256(bytes) })

/** A real archive with these files in it, served under its name. */
function archive(name: string, contents: Record<string, string>) {
  const folder = mkdtempSync(join(root, "packing-"))
  for (const [path, text] of Object.entries(contents)) {
    mkdirSync(dirname(join(folder, path)), { recursive: true })
    writeFileSync(join(folder, path), text)
    chmodSync(join(folder, path), 0o755)
  }
  const packed = join(root, name)
  execFileSync("tar", ["-czf", packed, "-C", folder, "."])
  const bytes = new Uint8Array(readFileSync(packed))
  files.set(name, bytes)
  return pin(name, bytes)
}

const fake = (devices: string) => `#!/bin/sh\necho "Available devices:"\necho "${devices}"\n`

describe("which build of the runner a computer gets", () => {
  const names = (input: Parameters<typeof LocalRunnerProgram.builds>[0]) =>
    LocalRunnerProgram.builds(input).map((build) => [build.card, ...build.files.map((file) => file.name)])

  test("an NVIDIA card with a new driver: CUDA first, then Vulkan, then the processor", () => {
    expect(names({ system: "linux", arch: "x64", card: "NVIDIA RTX 4000", driver: "590.48.01" })).toEqual([
      ["cuda", "llama-b13368-bin-ubuntu-cuda-13.5-x64.tar.gz", "cudart-llama-b13368-bin-ubuntu-cuda-13.5-x64.tar.gz"],
      ["cuda", "llama-b13368-bin-ubuntu-cuda-12.8-x64.tar.gz", "cudart-llama-b13368-bin-ubuntu-cuda-12.8-x64.tar.gz"],
      ["vulkan", "llama-b13368-bin-ubuntu-vulkan-x64.tar.gz"],
      ["cpu", "llama-b13368-bin-ubuntu-x64.tar.gz"],
    ])
  })

  test("an older driver gets the older CUDA, none at all gets Vulkan", () => {
    const windows = { system: "win32", arch: "x64", card: "NVIDIA GeForce RTX 3060" } as const
    expect(names({ ...windows, driver: "560.94" })[0]).toEqual([
      "cuda",
      "llama-b13368-bin-win-cuda-12.4-x64.zip",
      "cudart-llama-bin-win-cuda-12.4-x64.zip",
    ])
    expect(names(windows).map((build) => build[0])).toEqual(["vulkan", "cpu"])
    expect(names({ ...windows, driver: "470.1" }).map((build) => build[0])).toEqual(["vulkan", "cpu"])
  })

  test("another maker's card gets Vulkan, no card gets the processor, a Mac gets Metal", () => {
    expect(names({ system: "win32", arch: "x64", card: "AMD Radeon RX 7800" }).map((b) => b[0])).toEqual([
      "vulkan",
      "cpu",
    ])
    expect(names({ system: "linux", arch: "arm64" })).toEqual([["cpu", "llama-b13368-bin-ubuntu-arm64.tar.gz"]])
    expect(names({ system: "linux", arch: "x64", card: "ASPEED Graphics Family" }).map((b) => b[0])).toEqual(["cpu"])
    expect(names({ system: "darwin", arch: "arm64" })).toEqual([["metal", "llama-b13368-bin-macos-arm64.tar.gz"]])
  })

  test("says nothing fits where llama.cpp has no build", () => {
    expect(names({ system: "darwin", arch: "x64" })).toEqual([])
    expect(names({ system: "freebsd", arch: "x64" })).toEqual([])
  })
})

test("a person's own llama.cpp settings do not reach our runner", () => {
  process.env.LLAMA_ARG_CTX_SIZE = "7"
  try {
    const given = LocalRunnerProgram.environment("/some/where/llama-server", { LLAMA_API_KEY: "made-up" })
    expect(Object.keys(given).filter((name) => name.startsWith("LLAMA_ARG_"))).toEqual([])
    expect(given).toMatchObject({ LLAMA_API_KEY: "made-up" })
  } finally {
    delete process.env.LLAMA_ARG_CTX_SIZE
  }
})

describe("the download", () => {
  const body = new TextEncoder().encode("0123456789".repeat(1000))

  test("goes on where it was, and is checked before it counts", async () => {
    files.set("whole", body)
    const to = join(root, "resume", "whole")
    mkdirSync(dirname(to), { recursive: true })
    writeFileSync(`${to}.part`, body.slice(0, 4000))
    const seen: number[] = []
    ranges.length = 0
    await LocalRunnerProgram.fetchChecked({
      url: `${from}/whole`,
      to,
      ...pin("whole", body),
      progress: (n) => seen.push(n),
    })
    expect(ranges).toEqual(["bytes=4000-"])
    expect(sha256(new Uint8Array(readFileSync(to)))).toBe(sha256(body))
    expect(seen.at(-1)).toBe(body.length)
    expect(existsSync(`${to}.part`)).toBe(false)
  })

  test("a file that does not match its fingerprint is deleted and said so", async () => {
    files.set("changed", new TextEncoder().encode("x".repeat(body.length)))
    const to = join(root, "wrong", "changed")
    await expect(
      LocalRunnerProgram.fetchChecked({ url: `${from}/changed`, to, ...pin("changed", body) }),
    ).rejects.toThrow("does not match its fingerprint")
    expect([existsSync(to), existsSync(`${to}.part`)]).toEqual([false, false])
  })

  test("a download that ends early keeps what it has", async () => {
    files.set("short", body.slice(0, 100))
    const to = join(root, "short", "file")
    await expect(LocalRunnerProgram.fetchChecked({ url: `${from}/short`, to, ...pin("short", body) })).rejects.toThrow(
      "goes on where it was",
    )
    expect(readFileSync(`${to}.part`).length).toBe(100)
  })
})

describe.skipIf(process.platform === "win32")("putting the runner on this computer", () => {
  test("a build that cannot see the card is left for the next one, and its libraries stand beside it", async () => {
    const cuda = archive("cuda.tar.gz", { "llama-x/llama-server": fake("  (none)") })
    const cpu = archive("cpu.tar.gz", { "llama-x/llama-server": fake("  (none)") })
    const extra = archive("extra.tar.gz", { "cudart-x/libcudart.so.13": "library" })
    const home = join(root, "install")
    const seen: [number, number][] = []
    const done = await LocalRunnerProgram.install({
      root: home,
      from,
      builds: [
        { card: "cuda", files: [cuda, extra] },
        { card: "cpu", files: [cpu, extra] },
      ],
      progress: (here, all) => seen.push([here, all]),
    })
    expect(done.card).toBe("cpu")
    expect(done.skipped).toEqual(["cuda: the program does not see the card"])
    expect(readFileSync(join(dirname(done.program), "libcudart.so.13"), "utf8")).toBe("library")
    expect((await LocalRunnerProgram.installed(home))?.program).toBe(done.program)
    expect(seen.at(-1)).toEqual([cpu.bytes + extra.bytes, cpu.bytes + extra.bytes])
    expect(existsSync(join(home, "downloads", "cpu.tar.gz"))).toBe(false)
  })

  test("a build that sees the card is kept", async () => {
    const vulkan = archive("vulkan.tar.gz", { "llama-x/llama-server": fake("  Vulkan0: A card (8 MiB)") })
    const done = await LocalRunnerProgram.install({
      root: join(root, "install-vulkan"),
      from,
      builds: [{ card: "vulkan", files: [vulkan] }],
    })
    expect([done.card, done.skipped]).toEqual(["vulkan", []])
  })

  test("another version's program does not count, so a later one is fetched", async () => {
    const home = join(root, "older")
    mkdirSync(join(home, "program"), { recursive: true })
    writeFileSync(join(home, "program", "llama-server"), "")
    writeFileSync(
      join(home, "installed.json"),
      JSON.stringify({ version: "b1", card: "cpu", program: "program/llama-server", skipped: [] }),
    )
    expect(await LocalRunnerProgram.installed(home)).toBeUndefined()
  })

  test("when no build starts, what was downloaded does not stay", async () => {
    const blind = archive("blind.tar.gz", { "llama-x/llama-server": fake("  (none)") })
    const home = join(root, "none-starts")
    await expect(
      LocalRunnerProgram.install({ root: home, from, builds: [{ card: "cuda", files: [blind] }] }),
    ).rejects.toThrow("does not see the card")
    expect(existsSync(join(home, "downloads"))).toBe(false)
  })

  test("nothing installed, nothing said to be; no build says why", async () => {
    expect(await LocalRunnerProgram.installed(join(root, "empty"))).toBeUndefined()
    await expect(LocalRunnerProgram.install({ root: join(root, "none"), from, builds: [] })).rejects.toThrow("no build")
  })
})
