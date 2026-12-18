import { wslCliInstallCommand } from "../wsl/runtime"
import { expect, test } from "bun:test"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { binaryPath, parseRegistration } from "./bootstrap"
import { RemoteCli } from "./remote-cli"

test("ignores stopped services and registrations that do not match the healthy endpoint", () => {
  const registration = { url: "http://127.0.0.1:1234", password: "secret", version: "2.0.0", pid: 42 }
  const frame = `OPENCODE_SSH_REGISTRATION_BEGIN\n${JSON.stringify(registration)}\nOPENCODE_SSH_REGISTRATION_END\n`
  expect(parseRegistration(`OPENCODE_SSH_STATUS=stopped\n${frame}`)).toBeUndefined()
  expect(parseRegistration(`OPENCODE_SSH_STATUS=http://127.0.0.1:9999\n${frame}`)).toBeUndefined()
  expect(
    parseRegistration(
      `OPENCODE_SSH_STATUS=${registration.url}\nOPENCODE_SSH_REGISTRATION_BEGIN\ninvalid\nOPENCODE_SSH_REGISTRATION_END\n`,
    ),
  ).toBeUndefined()
})

test("rejects unsafe versions and platforms in remote installation paths", () => {
  expect(() => binaryPath('2.0.0"; whoami')).toThrow()
  expect(RemoteCli.archiveUrl("linux-x64-baseline-musl", "2.0.0-beta.1")).toBe(
    "https://models.rhobear.ai/releases/bin/2.0.0-beta.1/openrho-cli-linux-x64-baseline-musl.tar.gz",
  )
  expect(() => RemoteCli.installScript({ version: '2.0.0"; whoami', source: { type: "archive" } })).toThrow()
  expect(() => RemoteCli.archiveUrl("linux-x64;whoami", "2.0.0")).toThrow()
})

test("remote installs never reach OpenCode's registry, installer or beta channel", () => {
  const scripts = [
    RemoteCli.installScript({ version: "2.5.4", source: { type: "download", url: RemoteCli.archiveUrl("linux-arm64", "2.5.4") } }),
    RemoteCli.installScript({ version: "2.5.4", source: { type: "archive" } }),
    wslCliInstallCommand({ version: "2.5.4" }),
    wslCliInstallCommand({ version: "2.5.4", binary: "C:\\build\\rho" }),
  ].join("\n")
  expect(scripts).not.toMatch(/npmjs|anomalyco|raw\.githubusercontent|opencode\.ai/)
  expect(scripts).toContain("https://models.rhobear.ai/releases/bin/2.5.4/")
  expect("latestBeta" in RemoteCli).toBe(false)
})

test("downloaded CLI archives are checked against the release's SHA256SUMS before they are unpacked", () => {
  const url = RemoteCli.archiveUrl("linux-arm64", "2.5.4")
  const ssh = RemoteCli.installScript({ version: "2.5.4", source: { type: "download", url } })
  const wsl = wslCliInstallCommand({ version: "2.5.4" })
  for (const script of [ssh, wsl]) {
    expect(script).toContain("SHA256SUMS.txt")
    expect(script.indexOf("SHA256SUMS.txt")).toBeLessThan(script.indexOf("tar -xzf"))
    expect(script).toMatch(/sha256sum|shasum -a 256/)
  }
  expect(RemoteCli.sumsUrl("2.5.4")).toBe("https://models.rhobear.ai/releases/bin/2.5.4/SHA256SUMS.txt")
})

test("a client-downloaded archive must match its SHA256SUMS line", () => {
  const archive = new TextEncoder().encode("archive bytes")
  const digest = new Bun.CryptoHasher("sha256").update(archive).digest("hex")
  const name = "openrho-cli-linux-arm64.tar.gz"

  expect(() => RemoteCli.verifyArchive(archive, `${digest}  ${name}\n`, name)).not.toThrow()
  expect(() => RemoteCli.verifyArchive(archive, `${digest} *${name}\n`, name)).not.toThrow()
  expect(() => RemoteCli.verifyArchive(new TextEncoder().encode("tampered"), `${digest}  ${name}\n`, name)).toThrow()
  expect(() => RemoteCli.verifyArchive(archive, `${digest}  other.tar.gz\n`, name)).toThrow()
  expect(() => RemoteCli.verifyArchive(archive, "", name)).toThrow()
})

test("the remote checksum script refuses a tampered or unlisted archive before it exits cleanly", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "openrho-sums-"))
  const name = "openrho-cli-linux-arm64.tar.gz"

  try {
    await writeFile(path.join(dir, name), "archive bytes")
    const digest = new Bun.CryptoHasher("sha256").update("archive bytes").digest("hex")
    await writeFile(path.join(dir, "SHA256SUMS.txt"), `${digest}  ${name}\n`)
    const run = async (stagedBytes: string, sums = `file://${dir}/SHA256SUMS.txt`) => {
      const stage = await mkdtemp(path.join(dir, "stage-"))
      await writeFile(path.join(stage, "archive.tgz"), stagedBytes)
      const script = `set -eu\nstage=${RemoteCli.quote(stage)}\n${RemoteCli.checksumScript(`file://${dir}/${name}`, sums)}`
      return (await Bun.spawn(["sh", "-c", script], { stdout: "ignore", stderr: "ignore" }).exited)
    }

    expect(await run("archive bytes")).toBe(0)
    expect(await run("tampered")).not.toBe(0)
    expect(await run("archive bytes", `file://${dir}/missing`)).not.toBe(0)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test("the remote install asks for exactly the desktop's version and unpacks the CLI build's layout", () => {
  expect(RemoteCli.archiveUrl("linux-arm64", "2.5.4")).toBe("https://models.rhobear.ai/releases/bin/2.5.4/openrho-cli-linux-arm64.tar.gz")
  expect(RemoteCli.installScript({ version: "2.5.4", source: { type: "archive" } })).toContain('--version | awk')
  expect(RemoteCli.installScript({ version: "2.5.4", source: { type: "archive" } })).toContain("'2.5.4'")
  expect(RemoteCli.installScript({ version: "2.5.4", source: { type: "archive" } })).toContain("$stage/bin/rho")
  expect(wslCliInstallCommand({ version: "2.5.4" })).toContain("releases/bin/2.5.4/openrho-cli-")
  expect(wslCliInstallCommand({ version: "2.5.4" })).toContain("$stage/bin/rho")
})
