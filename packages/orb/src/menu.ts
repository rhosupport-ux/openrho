/** What a right click on the orb offers. */
export function entries(input: {
  platform: NodeJS.Platform
  atLogin: boolean
  /** Absent until there is an engine to show the settings of. */
  settings: ((tab: "general" | "notifications") => void) | undefined
  startAtLogin: (on: boolean) => void
  stopLooking: () => void
  quit: () => void
  /** Absent where there is no OpenRho to take the call. */
  call?: () => void
  /** Present where the orb came inside OpenRho: the whole app. */
  openEverything?: () => void
  /** The tray's own line: hide him, or bring him back. */
  seen?: { hidden: boolean; flip: () => void }
}) {
  // Only Windows and macOS let a program ask to be started at sign-in this way.
  const start = input.platform === "win32" ? "Start with Windows" : "Start when I sign in"
  return [
    ...(input.call ? [{ label: "Call Rho", click: input.call }] : []),
    ...(input.openEverything ? [{ label: "Open everything", click: input.openEverything }] : []),
    { label: "Settings", enabled: !!input.settings, click: () => input.settings?.("general") },
    { label: "Notifications", enabled: !!input.settings, click: () => input.settings?.("notifications") },
    ...(input.platform === "win32" || input.platform === "darwin"
      ? [
          {
            label: start,
            type: "checkbox" as const,
            checked: input.atLogin,
            click: () => input.startAtLogin(!input.atLogin),
          },
        ]
      : []),
    ...(input.seen ? [{ label: input.seen.hidden ? "Show Rho" : "Hide Rho", click: input.seen.flip }] : []),
    { label: "Stop looking at my screen", click: input.stopLooking },
    { label: "Quit Rho", click: input.quit },
  ] as { label: string; enabled?: boolean; type?: "checkbox"; checked?: boolean; click?: () => void }[]
}
