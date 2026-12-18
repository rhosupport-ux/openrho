import path from "node:path"

export type Channel = "local" | "dev" | "beta" | "prod"

const appNames: Record<Channel, string> = {
  local: "OpenRho Dev",
  dev: "OpenRho Dev",
  beta: "OpenRho Beta",
  prod: "OpenRho",
}

// The same IDs the installers register (electron-builder.config.ts APP_IDS), so the Windows shortcut's AppUserModelID
// matches the running app and OpenRho never shares a profile folder with an installed OpenCode desktop.
const appIDs: Record<Channel, string> = {
  local: "ai.rhobear.openrho.dev",
  dev: "ai.rhobear.openrho.dev",
  beta: "ai.rhobear.openrho.beta",
  prod: "ai.rhobear.openrho",
}

// Unpackaged dev runs keep the dev profile directory (`appID`), but use a separate Windows
// AppUserModelID: Electron writes a Start Menu `Electron.lnk` with the active AUMID on the first
// toast, which would otherwise shadow the installed OpenRho Dev shortcut and route its toast
// clicks to bare `electron.exe`.
const LOCAL_APP_USER_MODEL_ID = "ai.rhobear.openrho.local"

export function resolveIdentity(channel: Channel, packaged: boolean) {
  return {
    appName: packaged ? appNames[channel] : appNames.local,
    appID: packaged ? appIDs[channel] : appIDs.local,
    appUserModelID: packaged ? appIDs[channel] : LOCAL_APP_USER_MODEL_ID,
  }
}

export function isCollidingDevShortcut(
  shortcut: { readonly appUserModelId?: string; readonly target: string },
  appUserModelID: string,
  execPath: string,
) {
  if (!shortcut.appUserModelId) return false

  if (shortcut.appUserModelId.toLowerCase() !== appUserModelID.toLowerCase()) return false

  return path.win32.normalize(shortcut.target).toLowerCase() !== path.win32.normalize(execPath).toLowerCase()
}
