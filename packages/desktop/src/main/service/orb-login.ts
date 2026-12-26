// "Start with the computer" for an orb that lives inside OpenRho. Both are one program file there, so the orb's entry
// has a name of its own and starts the program with the orb's flag.

/** Starts OpenRho as the orb. */
export const ORB_FLAG = "--orb"

/** What a login item is written and read with; `name` is absent for an orb that is its own program. */
export function loginEntry(platform: NodeJS.Platform, name: string | undefined, program: string) {
  if (platform !== "win32" || !name) return {}
  return { path: program, args: [ORB_FLAG], name }
}

/**
 * Whether the computer starts it. Windows answers `openAtLogin` and `executableWillLaunchAtLogin` for the program file,
 * not for one entry, so an entry that shares its file with another is looked up by name. The person can also switch it
 * off in Task Manager; that is what counts then.
 */
export function startsAtLogin(
  platform: NodeJS.Platform,
  name: string | undefined,
  settings: { openAtLogin: boolean; launchItems?: readonly { name: string; enabled: boolean }[] },
) {
  if (platform !== "win32" || !name) return settings.openAtLogin
  return settings.launchItems?.some((item) => item.name === name && item.enabled) ?? false
}
