#!/usr/bin/env bun
import { $ } from "bun"
import { cp, exists } from "node:fs/promises"
import path from "node:path"
import { copyBuiltCliToResources, getCurrentCli, resolveChannel } from "./utils"
import { packVoice } from "./pack-voice"
import { verifyBundles } from "./verify-bundles"

// Prepares resources/ (icons, metainfo, the bundled CLI) for OPENRHO_CHANNEL and builds the app into out/.
// rho: the CLI always comes from ../cli/dist. The published one is OpenRho's, so a build without ours fails in every
// channel instead of shipping somebody else's engine.
const dir = path.resolve(import.meta.dir, "..")

const cli = path.resolve(dir, "../cli/dist")

const channel = resolveChannel()

process.chdir(dir)

await $`bun ./script/copy-icons.ts ${channel}`

await $`bun ./script/copy-metainfo.ts ${channel}`

const built = await exists(path.join(cli, getCurrentCli().package.replace("@openrho/", "")))

if (!built)
  throw new Error(
    `This build bundles the CLI from ${cli}, and ${getCurrentCli().package} is not there; build it first (packages/cli: OPENRHO_TARGET=${getCurrentCli().package.replace("@openrho/cli-", "")} bun run build)`,
  )

await copyBuiltCliToResources(cli)

await packVoice(path.join(dir, "resources/voice"))

await $`bunx electron-vite build`

await verifyBundles(path.join(dir, "out"))

// Rho, the orb, is this program started with --orb (src/main/orb.ts). It is built by its own package and goes beside.
await $`bun run build`.cwd(path.resolve(dir, "../orb"))

await cp(path.resolve(dir, "../orb/dist"), path.join(dir, "out/orb"), { recursive: true })
