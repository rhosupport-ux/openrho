import { expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

// sign-mac-cli.sh signs the macOS CLI archives with the Developer ID, notarises each binary and repacks the archive. The
// macOS tools do not exist here, so stubs on PATH record every call and answer like the real ones.
const script = path.join(import.meta.dir, "sign-mac-cli.sh")
const posix = test.skipIf(process.platform === "win32")

const SECRETS = {
  MAC_DEVID_P12_B64: Buffer.from("not-a-real-p12").toString("base64"),
  MAC_DEVID_P12_PASSWORD: "pw",
  ASC_KEY_ID: "KEYID",
  ASC_ISSUER_ID: "ISSUER",
  ASC_KEY_P8_B64: Buffer.from("not-a-real-p8").toString("base64"),
}

async function sh(cwd: string, args: string[], env: Record<string, string>) {
  const proc = Bun.spawn(args, { cwd, env, stdout: "pipe", stderr: "pipe" })
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ])
  return { stdout, stderr, code }
}

async function setup(opts: { notary?: string; macho?: boolean; runtime?: boolean; timestamp?: boolean } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), "sign-mac-cli-"))
  const bin = path.join(root, "stubs")
  const log = path.join(root, "calls.log")
  await mkdir(bin)
  await writeFile(log, "")
  const stub = async (name: string, body: string) => {
    await writeFile(path.join(bin, name), `#!/usr/bin/env bash\necho "${name} $*" >> "${log}"\n${body}\n`)
    await chmod(path.join(bin, name), 0o755)
  }
  await stub("security", `case "$1" in find-identity) echo '  1) ABCDEF0123 "Developer ID Application: Test (TEAM)"';; esac`)
  // Like the real tool it writes more after the Authority line; a reader that stops there must not break the check.
  await stub("codesign", `case "$1" in -dvv) echo "Authority=Developer ID Application: Test (TEAM)" >&2; sleep 0.05; printf '%s\\n' "TeamIdentifier=TEAM" ${opts.runtime === false ? "" : '"CodeDirectory v=20500 flags=0x10000(runtime)"'} ${opts.timestamp === false ? "" : '"Timestamp=Dec 20, 2026 at 10:20:15"'} >&2;; esac`)
  await stub("ditto", `shift 3; cp "$1" "$2" 2>/dev/null || touch "$2"`)
  await stub("xcrun", `case "$1" in notarytool) echo "${opts.notary ?? "status: Accepted"}";; esac`)
  await stub("spctl", `echo "rejected (the code is valid but does not seem to be an app)" >&2; exit 3`)
  await stub("file", `echo "${opts.macho === false ? "ASCII text" : "Mach-O 64-bit executable arm64"}"`)
  await stub("sleep", "true")

  const pkg = path.join(root, "pkg")
  await mkdir(path.join(pkg, "bin"), { recursive: true })
  await writeFile(path.join(pkg, "bin", "rho"), "binary-bytes")
  await writeFile(path.join(pkg, "package.json"), '{"name":"openrho-cli"}')
  const archives = path.join(root, "in")
  await mkdir(archives)
  const mk = async (name: string) => {
    const p = path.join(archives, name)
    await sh(root, ["tar", "-czf", p, "-C", pkg, "."], process.env as Record<string, string>)
    return p
  }
  const env = { ...(process.env as Record<string, string>), PATH: `${bin}:${process.env.PATH}`, RUNNER_TEMP: root, ...SECRETS }
  return { root, log, mk, env, out: path.join(root, "out") }
}

posix("refuses to run without a Developer ID secret and signs nothing", async () => {
  const t = await setup()
  const a = await t.mk("openrho-cli-darwin-arm64.tar.gz")
  const env = { ...t.env, MAC_DEVID_P12_B64: "" }
  const r = await sh(t.root, ["bash", script, t.out, a], env)
  expect(r.code).not.toBe(0)
  expect(r.stderr).toContain("MAC_DEVID_P12_B64")
  expect(await readFile(t.log, "utf8")).not.toContain("codesign --force")
  await rm(t.root, { recursive: true })
})

posix("only darwin archives are accepted", async () => {
  const t = await setup()
  const a = await t.mk("openrho-cli-linux-x64.tar.gz")
  const r = await sh(t.root, ["bash", script, t.out, a], t.env)
  expect(r.code).not.toBe(0)
  expect(r.stderr).toContain("darwin")
  expect(await readFile(t.log, "utf8")).not.toContain("codesign --force")
  await rm(t.root, { recursive: true })
})

posix("a bin/rho that is not a Mach-O file is refused", async () => {
  const t = await setup({ macho: false })
  const a = await t.mk("openrho-cli-darwin-arm64.tar.gz")
  const r = await sh(t.root, ["bash", script, t.out, a], t.env)
  expect(r.code).not.toBe(0)
  expect(r.stderr).toContain("Mach-O")
  await rm(t.root, { recursive: true })
})

posix("a notarisation that is not Accepted fails and leaves no archive behind", async () => {
  const t = await setup({ notary: "status: Invalid" })
  const a = await t.mk("openrho-cli-darwin-arm64.tar.gz")
  const r = await sh(t.root, ["bash", script, t.out, a], t.env)
  expect(r.code).not.toBe(0)
  expect(r.stderr + r.stdout).toContain("Accepted")
  expect(await readdir(t.out).catch(() => [])).toEqual([])
  await rm(t.root, { recursive: true })
})

// spctl --assess --type execute answers "does not seem to be an app" for every bare executable, notarised or not, so the
// shipped binary is judged by what codesign reports plus Apple's Accepted, never by spctl.
for (const [what, opts, needle] of [
  ["without the hardened runtime", { runtime: false }, "hardened runtime"],
  ["without a secure timestamp", { timestamp: false }, "timestamp"],
] as const) {
  posix(`a shipped binary ${what} is refused and leaves no archive behind`, async () => {
    const t = await setup(opts)
    const a = await t.mk("openrho-cli-darwin-arm64.tar.gz")
    const r = await sh(t.root, ["bash", script, t.out, a], t.env)
    expect(r.code).not.toBe(0)
    expect(r.stderr).toContain(needle)
    expect(await readdir(t.out).catch(() => [])).toEqual([])
    await rm(t.root, { recursive: true })
  })
}

posix("signs with the hardened runtime and entitlements, notarises a zip, repacks and writes checksums", async () => {
  const t = await setup()
  const a = await t.mk("openrho-cli-darwin-arm64.tar.gz")
  const b = await t.mk("openrho-cli-darwin-x64.tar.gz")
  const r = await sh(t.root, ["bash", script, t.out, a, b], t.env)
  expect(r.code, r.stderr).toBe(0)

  const calls = await readFile(t.log, "utf8")
  expect(calls).toMatch(/codesign --force --timestamp --options runtime --entitlements \S+mac-entitlements\.plist --identifier \S+ --sign ABCDEF0123 \S+\/bin\/rho/)
  expect(calls).toMatch(/xcrun notarytool submit \S+\.zip .*--wait/)
  expect(calls).toContain("codesign --verify --strict")
  expect(calls).toContain("security delete-keychain")

  expect((await readdir(t.out)).sort()).toEqual([
    "SHA256SUMS.txt",
    "openrho-cli-darwin-arm64.tar.gz",
    "openrho-cli-darwin-x64.tar.gz",
  ])
  const members = await sh(t.root, ["tar", "-tzf", path.join(t.out, "openrho-cli-darwin-arm64.tar.gz")], t.env)
  expect(members.stdout.split("\n").filter(Boolean).sort()).toEqual(["./", "./bin/", "./bin/rho", "./package.json"])
  const sums = await readFile(path.join(t.out, "SHA256SUMS.txt"), "utf8")
  expect(sums).toContain("openrho-cli-darwin-arm64.tar.gz")
  expect(sums).toContain("openrho-cli-darwin-x64.tar.gz")
  await rm(t.root, { recursive: true })
})
