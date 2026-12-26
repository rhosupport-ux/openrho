import { describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { renderHelp } from "./fixture/help"
import { cliName } from "@openrho/util/brand"

describe.concurrent("upgrade command", () => {
  test("is registered in root help and documents its options", async () => {
    const root = await renderHelp(["--help"])
    const help = await renderHelp(["upgrade", "--help"])
    expect(root.exitCode).toBe(0)
    expect(root.stdout).toContain("upgrade")
    expect(help.exitCode).toBe(0)
    expect(help.stdout).toContain("[<target>]")
    expect(help.stdout).toContain("--method")
    expect(help.stdout).toContain("-m")
  })

  // OpenRho is a hard fork: it never installs OpenCode's packages or script over itself, and replaces only the copy
  // our own installer put there. This one runs from source, so it is told the line to run.
  test("leaves a copy the installer did not put there, and says the one line", async () => {
    for (const args of [[], ["--method", "npm"], ["2.0.0", "-m", "bun"]]) {
      const result = await cli(args)
      expect(result.exitCode).toBe(1)
      expect(result.stdout).toContain("curl -fsSL https://rhobear.ai/install | sh")
      expect(result.stdout).not.toContain("OpenCode")
    }
  })

  test("rejects unsupported methods before attempting an upgrade", async () => {
    const result = await cli(["--method", "apt"])
    expect(result.exitCode).not.toBe(0)
  })
})

async function cli(args: string[], env: Record<string, string> = {}, entry = "fixture/upgrade.ts") {
  const root = await mkdtemp(path.join(os.tmpdir(), "opencode-upgrade-"))
  try {
    const child = Bun.spawn(
      [process.execPath, "--define", 'OPENRHO_VERSION="0.0.0-beta-old"', path.join(import.meta.dir, entry), ...args],
      {
        cwd: path.join(import.meta.dir, ".."),
        env: {
          ...process.env,
          OPENRHO_TEST_HOME: root,
          XDG_DATA_HOME: path.join(root, "data"),
          XDG_CONFIG_HOME: path.join(root, "config"),
          XDG_CACHE_HOME: path.join(root, "cache"),
          XDG_STATE_HOME: path.join(root, "state"),
          OPENRHO_DISABLE_AUTOUPDATE: "1",
          ...env,
        },
        stdout: "pipe",
        stderr: "pipe",
      },
    )
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ])
    expect(await Bun.file(path.join(root, "state", cliName, "service-local.json")).exists()).toBe(false)
    return { stdout, stderr, exitCode }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}
