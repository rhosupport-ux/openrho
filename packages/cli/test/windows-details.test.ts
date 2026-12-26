import { afterAll, expect, test } from "bun:test"
import { mkdtemp, rm } from "fs/promises"
import os from "os"
import path from "path"
import * as WindowsDetails from "../script/windows-details"

const target = "bun-windows-x64-baseline"
const cached = path.join(
  process.env.BUN_INSTALL_CACHE_DIR ?? path.join(os.homedir(), ".bun", "install", "cache"),
  `${target}-v${Bun.version}`,
)
const dir = await mkdtemp(path.join(os.tmpdir(), "windows-details-"))
afterAll(() => rm(dir, { recursive: true, force: true }))

// Needs Bun's 115 MB Windows program, which a build fetches; a computer that never built for Windows leaves it out.
test.if(await Bun.file(cached).exists())(
  "Windows shows our name and maker on the program, never Bun's",
  async () => {
    const program = await WindowsDetails.named({
      runtime: await WindowsDetails.runtimeFor(target, dir),
      version: "2.6.0",
      program: "openrho-cli.exe",
      icon: path.resolve(import.meta.dir, "../../desktop/icons/prod/icon.ico"),
      out: path.join(dir, "runtime.exe"),
    })
    const entry = path.join(dir, "hello.ts")
    await Bun.write(entry, `console.log("hello")\n`)
    const outfile = path.join(dir, "openrho-cli.exe")
    const built = await Bun.build({
      entrypoints: [entry],
      compile: { target, executablePath: program, outfile },
    })
    expect(built.success).toBe(true)
    expect(await WindowsDetails.details(outfile)).toEqual({
      CompanyName: "Sun Sponge, LLC",
      ProductName: "OpenRho",
      FileDescription: "OpenRho",
      OriginalFilename: "openrho-cli.exe",
    })
    // Windows starts only a program whose parts follow each other without a hole.
    expect(await WindowsDetails.holes(outfile)).toEqual([])
  },
  60_000,
)
