import { expect, test } from "bun:test"
import { statSync } from "node:fs"
import { cp, mkdtemp, realpath, rm } from "node:fs/promises"
import { createRequire } from "node:module"
import os from "node:os"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import type { Configuration } from "electron-builder"
import { getConfig } from "./electron-builder.config"
import { CLI_BINARIES, nodePtyPackage } from "./script/utils"
import { verifyPreviewBinding } from "./script/preview-binding"
import { resolveIdentity } from "./src/main/identity"

// Use electron-builder's matcher so the tests also cover its glob and directory traversal semantics.
const { FileMatcher } = createRequire(import.meta.resolve("electron-builder"))("app-builder-lib/out/fileMatcher")

const channels = [
  { channel: "dev", appId: "ai.rhobear.openrho.dev", productName: "OpenRho Dev", executable: "openrho-dev" },
  { channel: "beta", appId: "ai.rhobear.openrho.beta", productName: "OpenRho Beta", executable: "openrho-beta" },
  { channel: "prod", appId: "ai.rhobear.openrho", productName: "OpenRho", executable: "openrho" },
] as const

function load(channel: string, target?: string): Configuration {
  const previous = process.env.OPENCODE_CHANNEL
  const previousTarget = process.env.OPENCODE_TARGET
  process.env.OPENCODE_CHANNEL = channel

  if (target !== undefined) process.env.OPENCODE_TARGET = target
  else delete process.env.OPENCODE_TARGET

  try {
    return getConfig()
  } finally {
    delete process.env.OPENCODE_CHANNEL
    delete process.env.OPENCODE_TARGET

    if (previous !== undefined) process.env.OPENCODE_CHANNEL = previous

    if (previousTarget !== undefined) process.env.OPENCODE_TARGET = previousTarget
  }
}

function trimFilter(dir: string, config: Configuration) {
  const patterns = Array.isArray(config.files) ? config.files.flatMap((value) => (value ? [String(value)] : [])) : []

  return new FileMatcher(dir, "", (value: string) => value, [
    "**/*",
    ...patterns.filter((value) => value.startsWith("!")),
  ]).createFilter()
}

test.each(channels)("channel identity for $channel", ({ channel, appId, productName, executable }) => {
  const config = load(channel)
  expect(config.appId).toBe(appId)
  // The running app must claim the ID its installer registered: the Windows shortcut's AppUserModelID (taskbar
  // grouping, notifications) and the profile folder both come from it.
  expect(resolveIdentity(channel, true).appID).toBe(appId)
  expect(resolveIdentity(channel, true).appUserModelID).toBe(appId)
  // Installers, launchers, packages and the OS's "open with" prompt say OpenRho, never OpenCode.
  expect(config.productName).toBe(productName)
  expect(config.protocols).toEqual({ name: productName, schemes: ["opencode"] })
  expect(config.artifactName).toBe("openrho-desktop-${os}-${arch}.${ext}")
  expect(config.deb?.packageName).toBe(executable)
  expect(config.rpm?.packageName).toBe(executable)
  // Only prod follows OpenRho's own feed on models.rhobear.ai; dev and beta have none, so no packaged OpenRho can
  // offer OpenCode's updates from opencode.ai. macOS stays off until the app is Developer ID signed.
  if (channel === "prod") {
    expect(config.publish).toEqual({
      provider: "generic",
      url: "https://models.rhobear.ai/releases/openrho-desktop",
      // electron-updater would otherwise batch up to 1000 Range headers, which models.rhobear.ai answers 400.
      useMultipleRangeRequest: false,
    })
    expect(config.mac?.publish).toBeNull()
  } else {
    expect(config.publish).toBeNull()
  }
  expect(config.extraMetadata?.desktopName).toBe(`${appId}.desktop`)
  // Windows' CompanyName, the deb Maintainer and Homepage, and the copyright come from these, not OpenCode's package.json.
  expect(config.copyright).toBe("© Sun Sponge, LLC. RHOBEAR is a brand of Sun Sponge, LLC.")
  expect(config.extraMetadata?.author).toEqual({ name: "RHOBEAR", email: "support@rhobear.ai" })
  expect(config.extraMetadata?.homepage).toBe("https://rhobear.ai")
  expect(config.extraMetadata?.description).toBe("RHOBEAR's AI coding agent")
  // The executable must never end in `.desktop`: libappimage resolves the
  // AppImage's desktop entry by globbing `*.desktop`, and an ELF matching
  // that glob breaks integration (anomalyco/opencode#51867).
  expect(config.linux?.executableName).toBe(executable)
  expect(config.linux?.executableName).not.toMatch(/\.desktop$/)
  // The installed `.desktop` filename still derives from `desktopName` so
  // window association (StartupWMClass/desktop file basename) is unchanged.
  expect(config.linux?.syncDesktopName).toBe(true)
  expect(config.linux?.desktop?.entry?.StartupWMClass).toBe(appId)

  for (const fpm of [config.deb?.fpm, config.rpm?.fpm]) {
    expect(fpm).toContainEqual(expect.stringContaining(`/usr/share/metainfo/${appId}.metainfo.xml`))
    // OpenRho never shipped OpenCode's legacy hidden launcher, so no package installs one.
    expect(fpm?.some((entry) => entry.includes("/usr/share/applications/"))).toBe(false)
  }

  // Shared Electron binaries must not ship /usr/lib/.build-id links that collide with other Electron RPMs.
  // fpm rejects flags after the first src=dest mapping, so the flag must come first.
  expect(config.rpm?.fpm?.[0]).toBe("--rpm-rpmbuild-define=_build_id_links none")
  expect(config.deb?.fpm).not.toContain("--rpm-rpmbuild-define=_build_id_links none")
  expect(config.deb?.fpm?.[0]).toBe("--depends=libasound2t64 | libasound2")
  expect(config.rpm?.fpm?.[1]).toBe("--depends=libasound.so.2()(64bit)")
})

test.each([
  { channel: "dev", inspect: false },
  { channel: "beta", inspect: true },
  { channel: "prod", inspect: false },
])("Electron fuses for $channel", ({ channel, inspect }) => {
  // Absent keys keep Electron's defaults: NODE_OPTIONS stays on, the asar and file: fuses stay as they are.
  expect(load(channel).electronFuses).toEqual({
    enableCookieEncryption: true,
    runAsNode: false,
    enableNodeCliInspectArguments: inspect,
    resetAdHocDarwinSignature: true,
  })
})

// The NSIS step copies electron-builder's elevate.exe into the app after our signing step has run and signs it only
// through electron-builder's own sign hook, which we do not use, so it shipped unsigned (v2.5.1 run 50002570757).
// A one-click per-user installer never elevates, so the helper is left out; per-machine would force it back in.
test.each(channels)("$channel Windows installer is per-user and ships no unsigned elevate helper", ({ channel }) => {
  const nsis = load(channel).nsis
  expect(nsis?.oneClick).toBe(true)
  expect(nsis?.perMachine).toBe(false)
  expect(nsis?.packElevateHelper).toBe(false)
})

test.each(channels)("macOS bundle for $channel", ({ channel }) => {
  const config = load(channel)
  expect(config.mac?.icon).toBe(channel === "prod" ? "resources/icons/icon.icon" : "resources/icons/icon.icns")
  expect(config.dmg?.icon).toBe(channel === "prod" ? "resources/icons/icon.icns" : undefined)
  // The prod override must keep the rest of the shared macOS settings.
  expect(config.mac?.target).toEqual(["dmg", "zip"])

  for (const key of [
    "NSMicrophoneUsageDescription",
    "NSCameraUsageDescription",
    "NSDocumentsFolderUsageDescription",
    "NSDesktopFolderUsageDescription",
    "NSDownloadsFolderUsageDescription",
    "NSNetworkVolumesUsageDescription",
    "NSRemovableVolumesUsageDescription",
  ])
    expect(config.mac?.extendInfo?.[key], key).toMatch(/\S/)
})

test.each(channels)("$channel app icons are OpenRho's mark", async ({ channel }) => {
  // RHOBEAR's frosted claw (rhobear-design marks/), the mark OpenRho's screens already show (app/src/openrho/mark.ts).
  const mark = await Bun.file(
    path.join(import.meta.dirname, "../app/vendor/rhobear-design/marks/rhobear-claw-key.png"),
  ).bytes()

  expect(await Bun.file(path.join(import.meta.dirname, "icons", channel, "icon.png")).bytes()).toEqual(mark)
})

test("the production Icon Composer package references its bundled artwork", async () => {
  const icon = await Bun.file(path.join(import.meta.dirname, "icons/prod/icon.icon/icon.json")).json()
  expect(icon["supported-platforms"]).toEqual({ squares: ["macOS"] })
  const image = icon.groups[0].layers[0]["image-name"]
  expect(await Bun.file(path.join(import.meta.dirname, "icons/prod/icon.icon/Assets", image)).exists()).toBe(true)
})

test("shared packaging defaults", async () => {
  const config = load("dev")
  // Packaging runs in secretless build jobs; the release workflow signs and notarizes afterwards.
  expect(config.mac?.sign).toBeUndefined()
  expect(config.mac?.notarize).toBeUndefined()
  expect(config.win?.signtoolOptions).toBeUndefined()
  expect(config.dmg?.sign).not.toBe(true)
  expect(config.mac?.extendInfo?.NSAutoFillRequiresTextContentTypeForOneTimeCodeOnMac).toBe(true)
  const include = path.join(import.meta.dirname, "resources/windows/installer.nsh")
  expect(config.nsis?.include).toBe(include)
  expect(await Bun.file(include).exists()).toBe(true)
  expect(config.files).toContain("!resources/openrho-cli*")
  expect(config.extraResources).toEqual([
    { from: "resources/", to: "", filter: ["openrho-cli", "openrho-cli.exe", "openrho-cli.version"] },
  ])
})

test("trims external dependencies without excluding runtime files", () => {
  const fileStats = statSync(import.meta.filename)
  const dirStats = statSync(import.meta.dirname)
  const filter = trimFilter(import.meta.dirname, load("dev"))

  for (const prefix of ["node_modules/", "node_modules/parent/node_modules/"]) {
    const included = (file: string, stats = fileStats) => filter(path.join(import.meta.dirname, prefix, file), stats)

    // One file for each excluded pattern, including each brace alternative.
    for (const file of [
      "@zip.js/zip.js/dist/zip.js",
      ...["index.cjs", "index.min.js", "index-fflate.js", "deno.json", "eslint.config.mjs"].map(
        (name) => `@zip.js/zip.js/${name}`,
      ),
      ...["d.ts", "d.cts", "d.mts", "d.ts.map", "d.cts.map", "d.mts.map", "js.map", "cjs.map", "mjs.map"].map(
        (extension) => `unrelated/dist/index.${extension}`,
      ),
      "ajv/lib/core.ts",
      "ajv-formats/src/formats.ts",
      "js-yaml/dist/js-yaml.js",
      "js-yaml/dist/js-yaml.min.js",
      "js-yaml/dist/js-yaml.mjs.map",
      "js-yaml/bin/js-yaml.js",
    ]) {
      expect(included(file)).toBe(false)
    }

    for (const file of [
      "@zip.js/zip.js/index.js",
      "@zip.js/zip.js/lib/z-worker-inline.js",
      "electron-updater/out/main.js",
      "electron-updater/out/MacUpdater.js",
      "electron-updater/out/NsisUpdater.js",
      "electron-updater/out/providers/GitHubProvider.js",
      "builder-util-runtime/out/httpExecutor.js",
      "ajv/dist/ajv.js",
      "ajv/dist/refs/json-schema-draft-07.json",
      "ajv-formats/dist/formats.js",
      "js-yaml/index.js",
      "js-yaml/dist/js-yaml.mjs",
      "unrelated/dist/index.js",
      "unrelated/dist/index.cjs",
      "unrelated/dist/data.json",
      "unrelated/src/index.ts",
      ...["@zip.js/zip.js", "electron-updater", "builder-util-runtime", "ajv", "ajv-formats", "js-yaml"].flatMap(
        (name) => [`${name}/package.json`, `${name}/LICENSE`],
      ),
    ]) {
      expect(included(file)).toBe(true)
    }

    expect(included("@zip.js/zip.js/dist", dirStats)).toBe(false)
    expect(included("@zip.js/zip.js/lib", dirStats)).toBe(true)
  }

  for (const item of CLI_BINARIES) {
    const targetFilter = trimFilter(import.meta.dirname, load("prod", item.target))
    const active = nodePtyPackage(item.target)

    for (const candidate of CLI_BINARIES) {
      const pkg = nodePtyPackage(candidate.target)
      const included = targetFilter(path.join(import.meta.dirname, "node_modules", pkg, "lib/index.js"), fileStats)
      expect(included).toBe(pkg === active)
    }
  }
})

// The loader finds its binding beside it or, as an isolated install may lay it out, nested under it.
test.each([
  ["darwin", "arm64", "darwin-arm64", "beside"], ["darwin", "x64", "darwin-x64", "beside"],
  ["win32", "arm64", "win32-arm64-msvc", "beside"], ["win32", "x64", "win32-x64-msvc", "beside"],
  ["win32", "x64", "win32-x64-msvc", "nested"], ["darwin", "arm64", "darwin-arm64", "nested"],
] as const)("packaging %s/%s requires its unpacked preview addon, %s the loader", async (platform, arch, binding, layout) => {
  const resources = await realpath(await mkdtemp(path.join(os.tmpdir(), "preview-pack-")))
  const modules = path.join(resources, "app.asar.unpacked/node_modules")
  const name = `@yuuang/ffi-rs-${binding}`
  const pkg = path.join(layout === "nested" ? path.join(modules, "ffi-rs/node_modules") : modules, name)
  const addon = `ffi-rs.${binding}.node`

  try {
    await Bun.write(path.join(modules, "ffi-rs/package.json"), JSON.stringify({ main: "index.js", optionalDependencies: { [name]: "1.3.7" } }))
    await Bun.write(path.join(modules, "ffi-rs/index.js"), "module.exports = {}")
    await Bun.write(path.join(pkg, "package.json"), JSON.stringify({ main: addon, version: "1.3.7" }))

    if (platform === process.platform && arch === process.arch) {
      const source = createRequire(import.meta.resolve("ffi-rs")).resolve(name)
      await cp(source, path.join(pkg, addon))
      await verifyPreviewBinding(resources, platform, arch)
      // A binding of another version than the loader declares is not the one it was built against.
      await Bun.write(path.join(pkg, "package.json"), JSON.stringify({ main: addon, version: "1.3.2" }))
      await expect(verifyPreviewBinding(resources, platform, arch)).rejects.toThrow(addon)
      await Bun.write(path.join(pkg, "package.json"), JSON.stringify({ main: addon, version: "1.3.7" }))
      await rm(path.join(pkg, addon))
    }

    await expect(verifyPreviewBinding(resources, platform, arch)).rejects.toThrow(addon)
    await Bun.write(path.join(pkg, addon), "not a native library")
    await expect(verifyPreviewBinding(resources, platform, arch)).rejects.toThrow(addon)
  } finally {
    await rm(resources, { recursive: true, force: true })
  }
})

// Linux names an open file through /proc, so a Linux package loads no binding and needs none.
test.each(["arm64", "x64"] as const)("packaging linux/%s needs no preview addon", async (arch) => {
  const resources = await realpath(await mkdtemp(path.join(os.tmpdir(), "preview-pack-")))

  try {
    await verifyPreviewBinding(resources, "linux", arch)
  } finally {
    await rm(resources, { recursive: true, force: true })
  }
})

test("the trimmed Zip.js package can still export compressed logs", async () => {
  const config = load("dev")
  const dir = await mkdtemp(path.join(os.tmpdir(), "opencode-zip-package-"))
  const source = path.dirname(fileURLToPath(import.meta.resolve("@zip.js/zip.js/package.json")))
  const filter = trimFilter(dir, config)

  try {
    await cp(source, dir, {
      recursive: true,
      filter: (file) =>
        filter(path.join(dir, "node_modules/@zip.js/zip.js", path.relative(source, file)), statSync(file)),
    })
    const zip = await import(pathToFileURL(path.join(dir, "index.js")).href)
    const writer = new zip.ZipWriter(new zip.BlobWriter("application/zip"))
    await writer.add("desktop.log", new zip.BlobReader(new Blob(["diagnostic log\n".repeat(100)])))
    const reader = new zip.ZipReader(new zip.BlobReader(await writer.close()))
    const entries = await reader.getEntries()
    expect(entries.map((entry: { filename: string }) => entry.filename)).toEqual(["desktop.log"])
    expect(entries[0].compressionMethod).toBe(8)
    expect(await entries[0].getData(new zip.TextWriter())).toBe("diagnostic log\n".repeat(100))
    await reader.close()
    await zip.terminateWorkers()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
