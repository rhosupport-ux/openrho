import { expect, test } from "bun:test"
import { createWslRuntime, wslArgs, wslCliInstallCommand } from "./runtime"

test("wslArgs bypasses the distro default shell", () => {
  expect(wslArgs(["sh", "-lc", 'printf "%s\\n" "$HOME"'], "Debian")).toEqual([
    "-d",
    "Debian",
    "--exec",
    "sh",
    "-lc",
    'printf "%s\\n" "$HOME"',
  ])
  expect(wslArgs(["bash", "-se"], "Debian", "root")).toEqual([
    "-d",
    "Debian",
    "--user",
    "root",
    "--exec",
    "bash",
    "-se",
  ])
})

// Exercise the real wsl.exe argv path: with `--`, WSL routes the command line through the distro's
// default shell, which expands `$cli` to "" before `sh` runs the script (#48640).
const runtime = createWslRuntime((key) => key)

const distro =
  process.platform === "win32" && (await runtime.probeRuntime()).available
    ? (await runtime.listInstalled().catch(() => [])).find((item) => item.isDefault)?.name
    : undefined

// A cold WSL VM takes several seconds to answer.
test.skipIf(!distro)(
  "inline scripts keep their own variable expansion inside WSL",
  async () => {
    const result = await runtime.runWslSh(['cli="from-script"', 'printf "%s\\n" "$cli"'].join("\n"), distro)
    expect(result.code).toBe(0)
    expect(result.stdout.trim()).toBe("from-script")
  },
  30_000,
)

test("the WSL install downloads only our CLI build and checks it against SHA256SUMS before unpacking", () => {
  const script = wslCliInstallCommand({ version: "2.5.4" })
  const both = [script, wslCliInstallCommand({ version: "2.5.4", binary: "C:\\build\\rho" })].join("\n")
  expect(both).not.toMatch(/npmjs|anomalyco|raw\.githubusercontent|opencode\.ai/)
  expect(script).toContain("https://models.rhobear.ai/releases/bin/2.5.4/openrho-cli-")
  expect(script).toContain("$stage/bin/rho")
  expect(script).toContain("SHA256SUMS.txt")
  expect(script.indexOf("SHA256SUMS.txt")).toBeLessThan(script.indexOf("tar -xzf"))
  expect(script).toMatch(/sha256sum|shasum -a 256/)
})
