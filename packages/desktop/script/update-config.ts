import path from "node:path"
import { getConfig, PACKAGED_NAME } from "../electron-builder.config"

// Windows starts a downloaded update only when it is signed by this company. The address in the certificate is left out:
// it changes when the company moves, and every installed app would then refuse its update for good.
const PUBLISHER = 'CN="Sun Sponge, LLC", O="Sun Sponge, LLC", C=US'

// electron-builder writes resources/app-update.yml only for dmg, zip and nsis targets, not for --dir builds.
// electron-updater reads its feed from that file, so write the one those targets would: every publish option, as JSON
// scalars are valid YAML. A platform's own `publish` overrides the shared one, as in electron-builder. Without a feed
// (`publish: null`: dev and beta) it writes nothing, which keeps the updater off.
export async function writeUpdateConfig(resources: string, os: "mac" | "win") {
  const publish = feedFor(os)

  if (!publish) return

  // The cache folder electron-builder writes into its own app-update.yml: derived from the packaged name.
  const feed = {
    ...publish,
    updaterCacheDirName: `${PACKAGED_NAME}-updater`,
    ...(os === "win" && { publisherName: [PUBLISHER] }),
  }

  await Bun.write(
    path.join(resources, "app-update.yml"),
    Object.entries(feed)
      .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
      .join("\n") + "\n",
  )
}

function feedFor(os: "mac" | "win" | "linux") {
  const config = getConfig()
  const own = config[os]?.publish

  return own === undefined ? config.publish : own
}

// The feed files electron-builder writes beside a Windows or Linux package that has a feed: latest.yml and the
// installer's blockmap (differential download) on Windows, latest-linux.yml on Linux. Returns the ones to ship, and
// throws when a package with a feed lacks one, or one without a feed has them, so a bad build never looks green.
export function checkFeedFiles(os: "win" | "linux", files: string[]) {
  const isFeed = (file: string) =>
    os === "win" ? file === "latest.yml" || file.endsWith(".exe.blockmap") : file === "latest-linux.yml"

  const feed = files.filter(isFeed)

  if (!feedFor(os)) {
    if (feed.length > 0)
      throw new Error(`${os} package has no update feed but electron-builder wrote ${feed.join(", ")}`)

    return []
  }

  const blockmaps = files.flatMap((file) =>
    file.startsWith("openrho-desktop-") && file.endsWith(".exe") ? [`${file}.blockmap`] : [],
  )

  const required = os === "win" ? ["latest.yml", ...blockmaps] : ["latest-linux.yml"]
  const missing = required.filter((file) => !files.includes(file))

  if (missing.length > 0) throw new Error(`${os} package with an update feed is missing ${missing.join(", ")}`)

  return feed
}
