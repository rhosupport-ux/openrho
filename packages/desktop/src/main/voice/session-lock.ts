/**
 * Whether a Linux desktop is locked. Electron's lock-screen events are macOS and Windows only, and its idle state
 * never says "locked" there, so the session itself is asked (logind's LockedHint). A computer with no loginctl, or
 * with no session to ask, answers nothing, and the ear keeps its other guards.
 */
import { execFile } from "node:child_process"

/** How often the session is asked. A lock screen lasts minutes; the ear closes within one ask of it. */
export const LOCK_ASK_MS = 5_000

const TIMEOUT_MS = 1_500

/** Runs loginctl and gives what it printed. */
export function loginctl(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("loginctl", args, { timeout: TIMEOUT_MS, windowsHide: true }, (error, stdout) =>
      error ? reject(error) : resolve(stdout),
    )
  })
}

/** The session's own answer, or undefined where it cannot be asked. */
export async function readSessionLocked(
  run: (args: string[]) => Promise<string>,
  session: string | undefined,
): Promise<boolean | undefined> {
  if (!session) return undefined

  try {
    const answer = (await run(["show-session", session, "-p", "LockedHint", "--value"])).trim()

    // Only a session that says one of the two answers is believed.
    if (answer === "yes") return true

    if (answer === "no") return false

    return undefined
  } catch {
    return undefined
  }
}

/** Asks again and says whether the screen is locked, once per change. */
export function createLockWatch(read: () => Promise<boolean | undefined>, onChange: (locked: boolean) => void) {
  let last: boolean | undefined

  return async () => {
    const locked = await read()

    if (locked === undefined || locked === last) return

    last = locked
    onChange(locked)
  }
}
