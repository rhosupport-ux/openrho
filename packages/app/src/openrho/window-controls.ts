import type { Platform } from "@/runtime/platform/platform"

/** How wide the minimize, maximize and close buttons are together on Windows and Linux, at 100 % zoom. */
export const WINDOWS_CONTROLS_WIDTH = 138

/** Where macOS' close, minimize and zoom buttons end, in points from the window's left edge, with some air. */
const MAC_CONTROLS_END = 84

/**
 * The room the system's own window buttons take in the top corners: Windows draws them over the right one, macOS over
 * the left, and Linux where the desktop's own settings put them. Headers leave it free; what stands under them cannot be
 * pressed.
 */
export const windowControls = (platform: Platform) => {
  if (platform.platform !== "desktop") return {}
  const zoom = platform.webviewZoom?.() ?? 1

  return {
    "--openrho-window-controls":
      platform.os === "windows" || platform.os === "linux"
        ? `calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, calc(100vw - ${WINDOWS_CONTROLS_WIDTH / Math.max(zoom, 1)}px)))`
        : undefined,
    "--openrho-mac-controls":
      platform.os === "macos"
        ? `${MAC_CONTROLS_END / zoom}px`
        : platform.os === "linux"
          ? "env(titlebar-area-x, 0px)"
          : undefined,
  }
}
