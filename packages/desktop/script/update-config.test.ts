import { afterEach, expect, test } from "bun:test"
import { verifySignature } from "electron-updater/out/windowsExecutableCodeSignatureVerifier"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { AppInfo } from "app-builder-lib/out/appInfo"
import { getConfig } from "../electron-builder.config"
import { checkFeedFiles, writeUpdateConfig } from "./update-config"

const previous = process.env.OPENRHO_CHANNEL

afterEach(() => {
  if (previous === undefined) delete process.env.OPENRHO_CHANNEL
  else process.env.OPENRHO_CHANNEL = previous
})

// The updater turns on whenever app-update.yml sits in the app's resources (gui-plugins/src/updater/main.ts). Prod
// follows OpenRho's feed, on the Mac too (the release is Developer ID signed); dev and beta have no feed.
const FEED = "https://models.rhobear.ai/releases/openrho-desktop"

test.each(
  ["dev", "beta", "prod"].flatMap((channel) => [
    { channel, os: "mac" as const, resources: "OpenRho.app/Contents/Resources", feed: channel === "prod" },
    { channel, os: "win" as const, resources: "win-unpacked/resources", feed: channel === "prod" },
  ]),
)("$channel $os package update feed: $feed", async ({ channel, os: platform, resources, feed }) => {
  process.env.OPENRHO_CHANNEL = channel
  const dir = await mkdtemp(path.join(os.tmpdir(), "openrho-update-config-"))

  try {
    const target = path.join(dir, resources)

    await mkdir(target, { recursive: true })
    await writeUpdateConfig(target, platform)

    const file = Bun.file(path.join(target, "app-update.yml"))

    expect(await file.exists()).toBe(feed)

    if (feed) {
      const text = await file.text()

      expect(text).toContain('provider: "generic"')
      expect(text).toContain(`url: "${FEED}"`)
      expect(text).toContain('updaterCacheDirName: "openrho-updater"')
      expect(text).toContain("useMultipleRangeRequest: false")
      expect(text).not.toContain("opencode.ai")
    }
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

// pack.ts checks what electron-builder wrote, so a packaging change that drops the feed fails the release build.
const installers = { win: "openrho-desktop-win-x64.exe", linux: "openrho-desktop-linux-x86_64.AppImage" }

const feeds = { win: ["latest.yml", "openrho-desktop-win-x64.exe.blockmap"], linux: ["latest-linux.yml"] }

test.each(["win", "linux"] as const)("prod %s package must carry its feed files", (platform) => {
  process.env.OPENRHO_CHANNEL = "prod"

  expect(checkFeedFiles(platform, [installers[platform], ...feeds[platform]])).toEqual(feeds[platform])

  for (const missing of feeds[platform])
    expect(() =>
      checkFeedFiles(platform, [installers[platform], ...feeds[platform].filter((file) => file !== missing)]),
    ).toThrow(missing)
})

test.each(["dev", "beta"].flatMap((channel) => (["win", "linux"] as const).map((platform) => ({ channel, platform }))))(
  "$channel $platform package carries no feed",
  ({ channel, platform }) => {
    process.env.OPENRHO_CHANNEL = channel

    expect(checkFeedFiles(platform, [installers[platform]])).toEqual([])
    expect(() => checkFeedFiles(platform, [installers[platform], ...feeds[platform]])).toThrow("no update feed")
  },
)

// electron-builder writes a blockmap beside every NSIS installer unless told not to, with or without a feed.
test.each([
  { channel: "dev", differential: false },
  { channel: "beta", differential: false },
  { channel: "prod", differential: undefined },
])("$channel installer writes a blockmap only with a feed", ({ channel, differential }) => {
  process.env.OPENRHO_CHANNEL = channel

  expect(getConfig().nsis?.differentialPackage).toBe(differential)
})

// electron-builder writes the updater cache folder into app-update.yml from the packaged name, not from our publish
// options, so the proof is its own AppInfo fed with the metadata our config packages.
test("electron-builder derives openrho-updater from the packaged name", () => {
  // SAFETY: getBase always sets extraMetadata from an object with a string `name`.
  const metadata = getConfig().extraMetadata as { name: string; version?: string }
  // SAFETY: AppInfo reads only the metadata, productName and appDir given here to derive the cache folder.
  const info = new AppInfo(
    { metadata: { version: "1.0.0", ...metadata }, config: { productName: "OpenRho" }, appDir: "/tmp" } as never,
    null,
  )

  expect(info.updaterCacheDirName).toBe("openrho-updater")
})

// electron-updater's own check, with a stand-in for PowerShell that answers what Windows says about the file.
const OURS = 'CN="Sun Sponge, LLC", O="Sun Sponge, LLC", L=Mesa, S=Arizona, C=US'

test.skipIf(process.platform === "win32").each([
  { name: "ours", subject: OURS, status: 0, refused: false },
  { name: "ours after the company moved", subject: OURS.replace("Mesa", "Maricopa"), status: 0, refused: false },
  { name: "another maker's", subject: 'CN="Sun Sponge", O="Sun Sponge", C=US', status: 0, refused: true },
  { name: "our name in another country", subject: OURS.replace("C=US", "C=RU"), status: 0, refused: true },
  { name: "ours, but changed after signing", subject: OURS, status: 3, refused: true },
  { name: "not signed", subject: undefined, status: 2, refused: true },
])("a Windows update that is $name: refused $refused", async ({ subject, status, refused }) => {
  process.env.OPENRHO_CHANNEL = "prod"
  const dir = await mkdtemp(path.join(os.tmpdir(), "openrho-signature-"))
  const before = { path: process.env.PATH, cwd: process.cwd() }

  try {
    await writeUpdateConfig(dir, "win")

    const line = (await Bun.file(path.join(dir, "app-update.yml")).text())
      .split("\n")
      .find((text) => text.startsWith("publisherName: "))

    const file = path.join(dir, "update.exe")
    const answer = { Path: file, Status: status, SignerCertificate: subject ? { Subject: subject } : null }
    await writeFile(path.join(dir, "answer.json"), JSON.stringify(answer))
    await writeFile(path.join(dir, "powershell.exe"), `#!/bin/sh\ncat "${dir}/answer.json"\n`, { mode: 0o755 })
    await writeFile(path.join(dir, "chcp"), "#!/bin/sh\n", { mode: 0o755 })
    process.env.PATH = `${dir}:${before.path}`
    process.chdir(dir)

    const names: string[] = JSON.parse(line!.slice("publisherName: ".length))
    const result = await verifySignature(names, file, { info() {}, warn() {}, error() {} })
    expect(result !== null).toBe(refused)
  } finally {
    process.chdir(before.cwd)
    process.env.PATH = before.path
    await rm(dir, { recursive: true, force: true })
  }
})
