/**
 * Arguments (`webPreferences.additionalArguments`) that put a page on Windows' precise clock.
 *
 * On a computer whose processor has no steady counter, this Chromium lets each process pick one of Windows' two clocks
 * by chance (base/time/time_win.cc). Chrome tells its processes which one to use; Electron does not. The two clocks
 * drift apart by the time the computer slept, and a page on the coarse one is then told to draw that much later: every
 * click seems dead for half a minute. Elsewhere the switch changes nothing. Newer Chromium no longer picks by chance,
 * so this can go once Electron ships it.
 */
export const STEADY_CLOCK = (platform: NodeJS.Platform = process.platform) =>
  platform === "win32" ? ["--force-high-res-timeticks=enabled"] : []
