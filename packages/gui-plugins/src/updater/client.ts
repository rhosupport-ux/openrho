import type { AppUpdater } from "electron-updater"

// electron-updater sends a random id it keeps per install (.updaterId) as x-user-staging-id with every feed check.
// OpenRho sends no telemetry, so every install sends this same value instead. Staged rollouts still work: the
// rollout decision reads the id on the user's machine and never needs it on the server.
export const STAGING_ID_HEADER = "00000000-0000-0000-0000-000000000000"

/** Sets the update client's feed rules: stable channel, newer versions only, manual download, no install id. */
export function configureClient(
  client: AppUpdater,
  options: { readonly channel: string; readonly version: string; readonly installOnQuit: boolean },
) {
  client.channel = "latest"
  client.requestHeaders = {
    "User-Agent": `openrho/${options.channel === "prod" ? "latest" : options.channel}/${options.version}/desktop`,
    "x-user-staging-id": STAGING_ID_HEADER,
  }
  client.allowPrerelease = false
  // Setting `channel` turns allowDowngrade on. A feed naming an older version (a rollback, or a user ahead of the
  // feed) must never be offered or installed on quit as an update, so it goes back off after the channel.
  client.allowDowngrade = false
  client.autoDownload = false
  client.autoInstallOnAppQuit = options.installOnQuit
}

/**
 * Whether a downloaded update installs when the app quits, for people who never chose. On, so an update nobody
 * noticed still arrives; off for a Linux package (deb, rpm), where installing asks for an administrator's password.
 */
export const installsOnQuitByDefault = (platform: string, env: { readonly [key: string]: string | undefined }) =>
  platform !== "linux" || !!env.APPIMAGE
