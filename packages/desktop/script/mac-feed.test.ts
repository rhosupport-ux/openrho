import { afterEach, beforeEach, expect, test } from "bun:test"
import { findFile } from "electron-updater/out/providers/Provider"
import { GenericProvider } from "electron-updater/out/providers/GenericProvider"
import { createHash } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { getConfig } from "../electron-builder.config"
import { writeMacFeed } from "./mac-feed"

const previous = process.env.OPENRHO_CHANNEL
let dir: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "openrho-mac-feed-"))
  process.env.OPENRHO_CHANNEL = "prod"
})

afterEach(async () => {
  if (previous === undefined) delete process.env.OPENRHO_CHANNEL
  else process.env.OPENRHO_CHANNEL = previous
  await rm(dir, { recursive: true, force: true })
})

const ZIP = "openrho-desktop-mac-arm64.zip"

// The installed app's own reader: electron-updater's generic provider on macOS, given the address our build packs in.
// Only the network is a stand-in: a request is answered with the file of that name from the build folder.
function installed() {
  const asked: string[] = []
  const provider = new GenericProvider(
    // SAFETY: the prod config's publish is the generic provider object, checked by electron-builder.config.test.ts.
    getConfig().publish as never,
    { channel: "latest", isAddNoCacheQuery: false } as never,
    {
      platform: "darwin",
      isUseMultipleRangeRequest: false,
      executor: {
        request: (options: { path: string }) => {
          asked.push(options.path)
          return Bun.file(path.join(dir, path.basename(options.path))).text()
        },
      },
    } as never,
  )
  return { asked, provider }
}

test("the Mac feed is written from the signed zip and read by the installed app", async () => {
  const bytes = crypto.getRandomValues(new Uint8Array(4096))
  await Bun.write(path.join(dir, ZIP), bytes)

  await writeMacFeed(dir, "2.6.1")

  const app = installed()
  const info = await app.provider.getLatestVersion()
  // What MacUpdater downloads: a zip, never the disk image.
  const file = findFile(app.provider.resolveFiles(info), "zip", ["pkg", "dmg"])

  expect(app.asked).toEqual(["/releases/openrho-desktop/latest-mac.yml"])
  expect(info.version).toBe("2.6.1")
  expect(file?.url.href).toBe(`https://models.rhobear.ai/releases/openrho-desktop/${ZIP}`)
  expect(file?.info.sha512).toBe(createHash("sha512").update(bytes).digest("base64"))
  expect(file?.info.size).toBe(bytes.length)
})

test("a build folder without the zip writes no feed", async () => {
  await Bun.write(path.join(dir, "openrho-desktop-mac-arm64.dmg"), "disk image")

  await expect(writeMacFeed(dir, "2.6.1")).rejects.toThrow("no openrho-desktop-mac-*.zip")
  expect(await Bun.file(path.join(dir, "latest-mac.yml")).exists()).toBe(false)
})
