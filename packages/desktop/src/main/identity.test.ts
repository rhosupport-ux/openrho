import { expect, test } from "bun:test"
import { isCollidingDevShortcut, resolveIdentity } from "./identity"

test.each([
  {
    channel: "dev",
    packaged: true,
    appName: "OpenRho Dev",
    appID: "ai.rhobear.openrho.dev",
    appUserModelID: "ai.rhobear.openrho.dev",
  },
  {
    channel: "beta",
    packaged: true,
    appName: "OpenRho Beta",
    appID: "ai.rhobear.openrho.beta",
    appUserModelID: "ai.rhobear.openrho.beta",
  },
  {
    channel: "prod",
    packaged: true,
    appName: "OpenRho",
    appID: "ai.rhobear.openrho",
    appUserModelID: "ai.rhobear.openrho",
  },
  {
    channel: "local",
    packaged: false,
    appName: "OpenRho Dev",
    appID: "ai.rhobear.openrho.dev",
    appUserModelID: "ai.rhobear.openrho.local",
  },
  {
    channel: "dev",
    packaged: false,
    appName: "OpenRho Dev",
    appID: "ai.rhobear.openrho.dev",
    appUserModelID: "ai.rhobear.openrho.local",
  },
] as const)(
  "identity for $channel (packaged=$packaged) isolates unpackaged AUMID from installed channels",
  ({ channel, packaged, appName, appID, appUserModelID }) => {
    expect(resolveIdentity(channel, packaged)).toEqual({ appName, appID, appUserModelID })
  },
)

const installedExe = "C:\\Users\\user\\AppData\\Local\\Programs\\ai.rhobear.openrho.dev\\OpenRho Dev.exe"

const devElectron = "D:\\repo\\node_modules\\electron\\dist\\electron.exe"

test.each([
  {
    name: "unpackaged Electron.lnk claiming the installed dev AUMID",
    shortcut: { appUserModelId: "ai.rhobear.openrho.dev", target: devElectron },
    expected: true,
  },
  {
    name: "case-insensitive AUMID match",
    shortcut: { appUserModelId: "AI.Rhobear.OpenRho.Dev", target: devElectron },
    expected: true,
  },
  {
    name: "unpackaged Electron.lnk with the isolated local AUMID",
    shortcut: { appUserModelId: "ai.rhobear.openrho.local", target: devElectron },
    expected: false,
  },
  {
    name: "unrelated app shortcut",
    shortcut: { appUserModelId: "com.example.other", target: devElectron },
    expected: false,
  },
  {
    name: "shortcut without an AUMID",
    shortcut: { target: devElectron },
    expected: false,
  },
  {
    name: "shortcut targeting the installed executable itself",
    shortcut: { appUserModelId: "ai.rhobear.openrho.dev", target: installedExe.toLowerCase() },
    expected: false,
  },
])("isCollidingDevShortcut returns $expected for $name", ({ shortcut, expected }) => {
  expect(isCollidingDevShortcut(shortcut, "ai.rhobear.openrho.dev", installedExe)).toBe(expected)
})
