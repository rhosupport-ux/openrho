import { app, Menu, Tray } from "electron"
import { join } from "node:path"
import { APP_NAME } from "../constants"
import { onNativeTranslations, nativeT } from "./translations"

// extraResources in electron-builder.config.ts puts these beside the app.
const picture = () =>
  join(
    app.isPackaged ? process.resourcesPath : join(app.getAppPath(), "resources"),
    "icons",
    process.platform === "win32" ? "icon.ico" : "32x32.png",
  )

/**
 * OpenRho's place while no window is open (Windows and Linux; a Mac app stays in the Dock). The way back in, and the
 * way to really quit.
 */
export function createTray(input: { readonly open: () => void }) {
  const tray = new Tray(picture())

  const label = () => {
    tray.setToolTip(`${APP_NAME}: ${nativeT("desktop.tray.ready")}`)
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: nativeT("desktop.tray.open"), click: input.open },
        { label: nativeT("desktop.tray.ready"), enabled: false },
        { type: "separator" },
        { label: nativeT("desktop.tray.quit"), click: () => app.quit() },
      ]),
    )
  }

  label()
  const stop = onNativeTranslations(label)
  tray.on("click", input.open)

  return () => {
    stop()
    tray.destroy()
  }
}
