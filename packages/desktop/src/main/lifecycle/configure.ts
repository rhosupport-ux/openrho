import { randomUUID } from "node:crypto"
import { mkdirSync, rmSync } from "node:fs"
import { enableCompileCache } from "node:module"
import { homedir, tmpdir } from "node:os"
import path from "node:path"
import { app } from "electron"
import { debugBuild, memoryLogInterval } from "@openrho/gui-plugins/debug/options"
import { APP_ID, APP_NAME, APP_USER_MODEL_ID, CHANNEL } from "../constants"
import { debuggingSwitches } from "../diagnostics/options"
import { applySmoothScrolling } from "../native/smooth-scrolling"
import { rendererConnectSwitch } from "../windows/first-load"
import { DICTIONARY_URL, seedDictionaries } from "../native/dictionaries"

const testOnboarding = process.env.OPENRHO_TEST_ONBOARDING === "1"

const jsCallStackFeature = "DocumentPolicyIncludeJSCallStacksInCrashReports"

// Runs synchronously from the entry module, before Chromium is ready: command-line switches only
// take effect before ready, the single-instance lock is scoped to userData, and the early window
// needs userData to find the persisted window list and state.
// `data` is the folder this run keeps to itself: the orb has its own, so it and the app each hold their own lock.
export function configureApplication(data = APP_ID) {
  try {
    process.chdir(homedir())
  } catch {}

  process.env.OPENRHO_DISABLE_EMBEDDED_WEB_UI = "true"

  app.setName(APP_NAME)
  app.setAppUserModelId(APP_USER_MODEL_ID)
  app.commandLine.appendSwitch("proxy-bypass-list", "<-loopback>")
  app.commandLine.appendSwitch(...rendererConnectSwitch)
  const features = app.commandLine.getSwitchValue("enable-features")
  app.commandLine.appendSwitch("enable-features", features ? `${jsCallStackFeature},${features}` : jsCallStackFeature)

  const build = { packaged: app.isPackaged, channel: CHANNEL }

  const debug = debuggingSwitches(build, process.env.OPENRHO_DESKTOP_REMOTE_DEBUGGING_PORT,
    app.commandLine.hasSwitch("remote-debugging-port") ? app.commandLine.getSwitchValue("remote-debugging-port") : undefined,
    app.commandLine.hasSwitch("remote-debugging-pipe"))

  for (const name of ["remote-debugging-port", "remote-debugging-pipe", "remote-debugging-address"]) app.commandLine.removeSwitch(name)

  if (debug.pipe) app.commandLine.appendSwitch("remote-debugging-pipe")

  if (debug.port !== undefined) {
    app.commandLine.appendSwitch("remote-debugging-port", debug.port)
    app.commandLine.appendSwitch("remote-debugging-address", "127.0.0.1")
  }

  // Precise heap sizes need a launch switch. The debug bar's toggle starts the log without one.
  if (debugBuild(build) && memoryLogInterval(process.env.OPENRHO_DESKTOP_MEMORY_LOG) !== undefined)
    app.commandLine.appendSwitch("enable-precise-memory-info")

  const testRoot = createTestRoot()
  const customUserData = debugBuild(build) && !testRoot ? process.env.OPENRHO_DESKTOP_USER_DATA : undefined
  app.setPath(
    "userData",
    customUserData ?? (testRoot ? path.join(testRoot, data === APP_ID ? "desktop" : "orb") : path.join(app.getPath("appData"), data)),
  )

  if (customUserData) {
    app.setPath("sessionData", path.join(customUserData, "session"))
  }

  // Reads the settings store, so it runs once userData is set.
  applySmoothScrolling()

  if (testRoot) {
    app.setPath("sessionData", path.join(testRoot, "session"))

    if (testOnboarding) app.setPath("documents", path.join(testRoot, "documents"))
  }

  // Before any session exists: each one is told where dictionaries come from, and the shipped English is in place.
  app.on("session-created", (created) => created.setSpellCheckerDictionaryDownloadURL(DICTIONARY_URL))
  seedDictionaries(
    path.join(app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), "resources"), "dictionaries"),
    path.join(app.getPath("sessionData"), "Dictionaries"),
  )

  // V8 bytecode for the main bundle survives between launches, like the renderer's code cache.
  enableCompileCache(path.join(app.getPath("userData"), "compile-cache"))
}

export function acquireApplicationLock() {
  if (app.requestSingleInstanceLock()) return true
  app.quit()

  return false
}

function createTestRoot() {
  const root = testOnboarding
    ? path.join(tmpdir(), `openrho-onboarding-${randomUUID()}`)
    : process.env.OPENRHO_DESKTOP_TEST_ROOT

  if (!root) return undefined

  if (testOnboarding) rmSync(root, { recursive: true, force: true })

  for (const dir of ["data", "config", "cache", "state", "desktop", "session", "documents"])
    mkdirSync(path.join(root, dir), { recursive: true })

  if (testOnboarding) process.env.OPENRHO_DB = ":memory:"

  process.env.XDG_DATA_HOME = path.join(root, "data")
  process.env.XDG_CONFIG_HOME = path.join(root, "config")
  process.env.XDG_CACHE_HOME = path.join(root, "cache")
  process.env.XDG_STATE_HOME = path.join(root, "state")

  return root
}
