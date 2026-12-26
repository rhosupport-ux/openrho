import { app } from "electron"
import { APP_ID } from "../constants"
import { READY_FOR_PHONE_KEY } from "../storage/keys"
import { getStore } from "../storage/store"
import { startsAtLogin } from "./orb-login"

/** Started by the computer itself at sign-in: no window, only the tray. */
export const BACKGROUND_FLAG = "--background"

/** Whether OpenRho stays when its windows close, so that the phone reaches this computer. Undefined until asked. */
export function getReadyForPhone(): boolean | undefined {
  const value = getStore().get(READY_FOR_PHONE_KEY)

  return typeof value === "boolean" ? value : undefined
}

export function setReadyForPhone(enabled: boolean) {
  getStore().set(READY_FOR_PHONE_KEY, enabled)
}

/** Whether the person lets their phone reach this computer, read as the service does. */
export async function phoneAccess() {
  const [{ readRemoteSetting }, { readCloudSession, rhoHome }] = await Promise.all([
    import("@openrho/core/rho/remote-setting"),
    import("@openrho/core/rho/session"),
  ])

  const home = rhoHome()

  return readRemoteSetting(home).enabled && readCloudSession(home) !== null
}

const loginItem = () =>
  process.platform === "win32" ? { path: process.execPath, args: [BACKGROUND_FLAG], name: APP_ID } : {}

/** Linux has no such list that every desktop reads, so there it cannot be offered. */
export const canStartWithComputer = () => app.isPackaged && process.platform !== "linux"

export function getStartsWithComputer() {
  if (!canStartWithComputer()) return false

  // By name: the orb starts this same program file with an entry of its own.
  return startsAtLogin(process.platform, APP_ID, app.getLoginItemSettings(loginItem()))
}

export function setStartsWithComputer(enabled: boolean) {
  if (canStartWithComputer()) app.setLoginItemSettings({ ...loginItem(), openAtLogin: enabled })
}

export const startedInBackground = () =>
  process.argv.includes(BACKGROUND_FLAG) ||
  (process.platform === "darwin" && app.isPackaged && app.getLoginItemSettings().wasOpenedAtLogin)
