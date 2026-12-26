import { afterAll, beforeAll, expect, test } from "bun:test"
import http from "node:http"
import { mkdtemp, rm, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import type { AddressInfo } from "node:net"
import os from "node:os"
import path from "node:path"
import type { AppAdapter } from "electron-updater/out/AppAdapter"
import { AppUpdater } from "electron-updater/out/AppUpdater"
import { configureClient, installsOnQuitByDefault } from "./client"

// SAFETY: builder-util-runtime is electron-updater's own dependency and exports the abstract HttpExecutor class.
const runtime = createRequire(require.resolve("electron-updater/out/AppUpdater"))("builder-util-runtime") as {
  HttpExecutor: abstract new () => object
}

// The real pinned electron-updater, fed by a local generic feed, with a fake Electron app per profile.
class TestUpdater extends AppUpdater {
  constructor(app: AppAdapter) {
    super(null, app)
  }

  protected doDownloadUpdate(): Promise<string[]> {
    throw new Error("not used")
  }

  quitAndInstall() {}
}

class NodeExecutor extends runtime.HttpExecutor {
  createRequest(options: http.RequestOptions, callback: (response: http.IncomingMessage) => void) {
    return http.request(options, callback)
  }
}

const feed = { version: "2.5.1", base: "", requests: new Array<http.IncomingHttpHeaders>(), dirs: new Array<string>() }

const server = http.createServer((req, res) => {
  feed.requests.push(req.headers)
  res.setHeader("content-type", "text/yaml")
  res.end(
    [
      `version: ${feed.version}`,
      "files:",
      "  - url: openrho-desktop-win-x64.exe",
      `    sha512: ${"A".repeat(86)}==`,
      "    size: 1",
      "path: openrho-desktop-win-x64.exe",
      `sha512: ${"A".repeat(86)}==`,
      "releaseDate: '2026-12-16T00:00:00.000Z'",
    ].join("\n"),
  )
})

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))

  // SAFETY: a TCP server that is listening reports an AddressInfo, never a pipe name or null.
  const { port } = server.address() as AddressInfo

  feed.base = `http://127.0.0.1:${port}`
})

afterAll(async () => {
  server.close()
  await Promise.all(feed.dirs.map((dir) => rm(dir, { recursive: true, force: true })))
})

// One installed OpenRho 2.5.1: its own profile folder (where electron-updater keeps .updaterId) and app-update.yml.
async function install() {
  const dir = await mkdtemp(path.join(os.tmpdir(), "openrho-updater-"))
  const config = path.join(dir, "app-update.yml")

  feed.dirs.push(dir)
  await writeFile(config, `provider: generic\nurl: ${feed.base}\nupdaterCacheDirName: openrho-test-updater\n`)

  const updater = new TestUpdater({
    version: "2.5.1",
    name: "OpenRho",
    isPackaged: true,
    appUpdateConfigPath: config,
    userDataPath: dir,
    baseCachePath: dir,
    whenReady: () => Promise.resolve(),
    relaunch() {},
    quit() {},
    onQuit() {},
  })

  // electron-updater builds its Electron net executor only when it creates the app adapter itself.
  Object.assign(updater, { httpExecutor: new NodeExecutor() })
  updater.logger = null
  configureClient(updater, { channel: "prod", version: "2.5.1", installOnQuit: false })

  return updater
}

test("two installs send the same feed request: no per-install id", async () => {
  feed.version = "2.5.1"
  feed.requests.length = 0
  await (await install()).checkForUpdates()
  await (await install()).checkForUpdates()

  expect(feed.requests).toHaveLength(2)

  const [first, second] = feed.requests

  expect(first["x-user-staging-id"]).toBe(second["x-user-staging-id"])
  expect(first["user-agent"]).toBe(second["user-agent"])
  expect(first["user-agent"]).toBe("openrho/latest/2.5.1/desktop")
})

test.each([
  { version: "2.5.2", available: true },
  { version: "2.5.1", available: false },
  { version: "2.5.0", available: false },
  { version: "1.0.0", available: false },
])("feed $version for installed 2.5.1: update available $available", async ({ version, available }) => {
  feed.version = version

  const updater = await install()
  const result = await updater.checkForUpdates()

  expect(result?.isUpdateAvailable).toBe(available)
  expect(updater.allowDowngrade).toBe(false)
})

// A downloaded update nobody noticed installs at the next close; a deb or rpm would ask for a password then.
test.each([
  { platform: "win32", env: {}, installs: true },
  { platform: "darwin", env: {}, installs: true },
  { platform: "linux", env: { APPIMAGE: "/home/a/OpenRho.AppImage" }, installs: true },
  { platform: "linux", env: {}, installs: false },
])("on $platform with $env an update installs on quit by default: $installs", ({ platform, env, installs }) => {
  expect(installsOnQuitByDefault(platform, env)).toBe(installs)
})
