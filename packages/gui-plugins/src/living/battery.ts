interface Battery extends EventTarget {
  readonly level: number
  readonly charging: boolean
}

declare global {
  /** Chromium has this; the DOM's own types do not. */
  interface Navigator {
    getBattery?(): Promise<Battery>
  }
}

/** Says whether the battery is low, now and at each change: a fifth or less, and not charging. Returns the way to end it. */
export function watchBattery(computer: Pick<Navigator, "getBattery">, tell: (low: boolean) => void) {
  const gone = new AbortController()

  void computer
    .getBattery?.()
    .then((battery) => {
      if (gone.signal.aborted) return
      const say = () => tell(!battery.charging && battery.level <= 0.2)

      battery.addEventListener("levelchange", say, { signal: gone.signal })
      battery.addEventListener("chargingchange", say, { signal: gone.signal })
      say()
    })
    // A computer that tells nothing counts as one with a cable.
    .catch(() => undefined)

  return () => gone.abort()
}
