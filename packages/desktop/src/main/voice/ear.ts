import type { EventEmitter } from "node:events"

/**
 * When the ear is open. The switch is the person's; a live talk, dictation, a locked or sleeping computer and Rho's own
 * reading all close it. Pure, so the rules can be read and tested without a microphone or a window.
 */
export type EarPauseReason = "talking" | "dictating" | "locked" | "reading"

export type EarGate = {
  enabled: boolean
  talking: boolean
  dictating: boolean
  locked: boolean
  reading: boolean
}

export type EarOpening = { open: true } | { open: false; reason?: EarPauseReason }

/** Open only when the switch is on and nothing else holds the microphone. Locked wins over everything else. */
export function earGate(state: EarGate): EarOpening {
  if (!state.enabled) return { open: false }

  if (state.locked) return { open: false, reason: "locked" }

  if (state.talking) return { open: false, reason: "talking" }

  if (state.dictating) return { open: false, reason: "dictating" }

  if (state.reading) return { open: false, reason: "reading" }

  return { open: true }
}

/** One call per hit: nothing else is heard for three seconds after one. */
export const HIT_PAUSE_MS = 3_000

export function hitAllowed(lastHit: number | undefined, now: number): boolean {
  return lastHit === undefined || now - lastHit >= HIT_PAUSE_MS
}

/** Whether the computer is locked as the app starts. Electron refuses a threshold of 0. */
export function lockedNow(monitor: { getSystemIdleState(threshold: number): string }) {
  return monitor.getSystemIdleState(1) === "locked"
}

/**
 * Closes the ear while the computer is locked or asleep, each on its own: a computer that wakes up may still be locked,
 * and says so only by the unlock that follows. Returns the end of the watch.
 */
export function watchPower(
  power: Pick<EventEmitter, "on" | "off">,
  ear: { setLocked(locked: boolean): void; setAsleep(asleep: boolean): void },
) {
  const lock = () => ear.setLocked(true)
  const unlock = () => ear.setLocked(false)
  const sleep = () => ear.setAsleep(true)
  const wake = () => ear.setAsleep(false)

  power.on("lock-screen", lock)
  power.on("unlock-screen", unlock)
  power.on("suspend", sleep)
  power.on("resume", wake)

  return () => {
    power.off("lock-screen", lock)
    power.off("unlock-screen", unlock)
    power.off("suspend", sleep)
    power.off("resume", wake)
  }
}
