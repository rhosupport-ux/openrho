/**
 * How long a window's process waits for the main process, in seconds. Chromium's own 15 s is too short for a first
 * start on a slow computer: the process then ends itself (clean-exit, code 0) and the person sees "OpenRho window
 * terminated unexpectedly". Chromium passes this switch on to every window's process.
 */
export const RENDERER_CONNECT_SECONDS = 120

export const rendererConnectSwitch = ["ipc-connection-timeout", String(RENDERER_CONNECT_SECONDS)] as const

/**
 * Holds "not responding" back while the window has no page yet: a slow first start is not a hang, and there is nothing
 * to save by relaunching. A window that still has no page when the wait is over reports it after all.
 */
export function createFirstLoadHold(report: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined

  const release = () => {
    clearTimeout(timer)
    timer = undefined
  }

  return {
    unresponsive(url: string | undefined) {
      if (url) return report()
      timer ??= setTimeout(() => {
        timer = undefined
        report()
      }, RENDERER_CONNECT_SECONDS * 1_000)
    },
    /** The page loaded, the window answered again, its process is gone, or it closed. */
    release,
  }
}
