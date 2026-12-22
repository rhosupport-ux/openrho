import type { App, BrowserWindow } from "electron"

export type FocusableWindow = Pick<BrowserWindow, "isMinimized" | "restore" | "show" | "focus">

export function showWindow(win: Pick<FocusableWindow, "isMinimized" | "restore" | "show"> | null | undefined) {
  if (!win) return

  if (win.isMinimized()) win.restore()
  win.show()
}

/**
 * Puts a window in front of the program the person is in, as after a sign-in in the browser. Windows refuses that to a
 * program in the background and only flashes its taskbar button; a window that is on top for a moment is let through.
 */
export function raiseWindow(
  win: Pick<BrowserWindow, "isMinimized" | "restore" | "focus" | "setAlwaysOnTop" | "isAlwaysOnTop"> | null | undefined,
  app: Pick<App, "focus">,
  platform: NodeJS.Platform = process.platform,
) {
  if (!win) return
  const lift = platform === "win32" && !win.isAlwaysOnTop()

  if (lift) win.setAlwaysOnTop(true)
  focusWindow(win, app)

  if (lift) win.setAlwaysOnTop(false)
}

export function focusWindow(
  win: Pick<FocusableWindow, "isMinimized" | "restore" | "focus"> | null | undefined,
  app: Pick<App, "focus">,
) {
  if (!win) return

  if (win.isMinimized()) win.restore()

  if (process.platform === "darwin") app.focus({ steal: true })
  win.focus()
}
