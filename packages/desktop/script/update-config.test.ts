import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { AppInfo } from "app-builder-lib/out/appInfo"
import { getConfig } from "../electron-builder.config"
import { checkFeedFiles, writeUpdateConfig } from "./update-config"

const previous = process.env.OPENCODE_CHANNEL

afterEach(() => {
  if (previous === undefined) delete process.env.OPENCODE_CHANNEL
  else process.env.OPENCODE_CHANNEL = previous
})

// The updater turns on whenever app-update.yml sits in the app's resources (gui-plugins/src/updater/main.ts). Only
// prod Windows follows OpenRho's feed; macOS waits for Developer ID signing, because Squirrel.Mac refuses an update to
// an unsigned app, and dev and beta have no feed.
const FEED = "https://models.rhobear.ai/releases/openrho-desktop"

test.each(
  ["dev", "beta", "prod"].flatMap((channel) => [
    { channel, os: "mac" as const, resources: "OpenRho.app/Contents/Resources", feed: false },
    { channel, os: "win" as const, resources: "win-unpacked/resources", feed: channel === "prod" },
  ]),
)("$channel $os package update feed: $feed", async ({ channel, os: platform, resources, feed }) => {
  process.env.OPENCODE_CHANNEL = channel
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
  process.env.OPENCODE_CHANNEL = "prod"

  expect(checkFeedFiles(platform, [installers[platform], ...feeds[platform]])).toEqual(feeds[platform])

  for (const missing of feeds[platform])
    expect(() =>
      checkFeedFiles(platform, [installers[platform], ...feeds[platform].filter((file) => file !== missing)]),
    ).toThrow(missing)
})

test.each(["dev", "beta"].flatMap((channel) => (["win", "linux"] as const).map((platform) => ({ channel, platform }))))(
  "$channel $platform package carries no feed",
  ({ channel, platform }) => {
    process.env.OPENCODE_CHANNEL = channel

    expect(checkFeedFiles(platform, [installers[platform]])).toEqual([])
    expect(() => checkFeedFiles(platform, [installers[platform], ...feeds[platform]])).toThrow("no update feed")
  },
)

// electron-builder writes the updater cache folder into app-update.yml from the packaged name, not from our publish
// options, so the proof is its own AppInfo fed with the metadata our config packages.
test("electron-builder derives openrho-updater from the packaged name", () => {
  const metadata = getConfig().extraMetadata as { name: string; version?: string }
  const info = new AppInfo({ metadata: { version: "1.0.0", ...metadata }, config: { productName: "OpenRho" }, appDir: "/tmp" } as never, null)

  expect(info.updaterCacheDirName).toBe("openrho-updater")
})
