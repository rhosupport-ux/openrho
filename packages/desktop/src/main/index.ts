// Imported first so its evaluation stamps the moment Electron handed control to this module.
import { marks } from "./lifecycle/marks"
import { app } from "electron"
import { APP_ID } from "./constants"
import { acquireApplicationLock, configureApplication } from "./lifecycle/configure"
import { captureLaunchLinks } from "./lifecycle/launch-links"
import { ORB_FLAG } from "./service/orb-login"
import { getReadyForPhone, startedInBackground } from "./service/phone"
import { startSidecarProbe } from "./service/sidecar-probe"
import { registerStorageSnapshotHandler } from "./storage/snapshot"
import { createEarlyWindow, earlyWindowClosed } from "./windows/early"
import { rendererAssetsServed } from "./windows/protocol"
import { registerRendererScheme } from "./windows/scheme"

// This module stays small on purpose. Electron holds the ready event until the entry module has
// finished, and the first window should be on screen before the rest of the main process — a few
// hundred milliseconds of module evaluation and layers — loads. Configuration and the scheme must
// precede ready; the window is created the moment ready fires; everything else is imported after.
// `--orb` starts this program as Rho, the orb on the screen, and nothing of the app.
const orb = process.argv.includes(ORB_FLAG)

configureApplication(orb ? `${APP_ID}.orb` : APP_ID)

if (orb) void import("./orb")

if (!orb && acquireApplicationLock()) {
  captureLaunchLinks()
  registerRendererScheme()
  // Window first, then the bundle: starting the import before ready delays ready itself, because the
  // module graph evaluates on the same thread Chromium needs to finish initialising.
  void app.whenReady().then(async () => {
    marks.ready = Date.now()
    registerStorageSnapshotHandler()

    if (!(startedInBackground() && getReadyForPhone() === true)) createEarlyWindow()
    marks.window = Date.now()
    startSidecarProbe()

    // The window's renderer is already loading. Its HTML and preloaded chunks are served from this
    // thread, so the bundle waits for that burst to be answered (or a cap) before it evaluates.
    if (!process.env.ELECTRON_RENDERER_URL) await rendererAssetsServed({ quietMs: 40, capMs: 400 })
    marks.served = Date.now()

    // Closing the first window before now quit the app; loading the layers would only start work it interrupts.
    if (earlyWindowClosed()) return

    return import("./desktop")
  })
}
