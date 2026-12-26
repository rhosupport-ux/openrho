/**
 * The ear in the desktop app: the switch, the conditions that close it, and the one process that listens. It is started
 * only while the switch is on and no talk, dictation, lock or reading holds the microphone; every other moment the
 * process is gone. Nothing heard is kept; a hit only says that a talk should open.
 */
import type { EarState, EarStatus } from "@openrho/app/ear-platform"
import { createKwsKit, loadKwsConfig, type EngineProcess, type KwsConfig, type KwsEvent } from "@openrho/voice-kit"
import { earGate, hitAllowed, type EarGate } from "./ear"

// Sound still in the speaker and the microphone's own delay outlast the last frame of a reading.
const READING_TAIL_MS = 600

export function createEarService(options: {
  config?: KwsConfig
  dir: string
  engine: () => EngineProcess
  unavailable?: () => string | null
  fetch?: typeof fetch
  /** A keyword was heard, once per three seconds. The window comes forward and a talk opens. */
  onHeard: () => void
  onChange: (state: EarState) => void
}) {
  let config: KwsConfig | undefined
  let configError: string | undefined

  try {
    config = options.config ?? loadKwsConfig()
  } catch (error) {
    configError = error instanceof Error ? error.message : String(error)
  }

  const kit = config
    ? createKwsKit({
        config,
        dir: options.dir,
        engine: options.engine,
        unavailable: options.unavailable,
        fetch: options.fetch,
      })
    : undefined

  let enabled = false
  let locked = false
  let asleep = false
  let failure: string | undefined
  let starting: Promise<void> | undefined
  let lastHit: number | undefined
  let readingTimer: ReturnType<typeof setTimeout> | undefined
  // What each window holds: a live talk, a dictation, or its own reading sounding. A window that goes away holds nothing.
  const talkers = new Set<number>()
  const dictaters = new Set<number>()
  const readers = new Set<number>()
  // Sound still in the speaker outlasts the last frame of a reading, which is no longer in a window.
  let readingTail = false

  const hold = (windows: Set<number>, window: number, active: boolean) => {
    const had = windows.has(window)

    if (active) windows.add(window)
    else windows.delete(window)

    return had !== active
  }

  const gate = (): EarGate => ({
    enabled,
    talking: talkers.size > 0,
    dictating: dictaters.size > 0,
    locked: locked || asleep,
    reading: readers.size > 0 || readingTail,
  })

  const status = (): EarStatus => {
    if (configError) return { state: "unavailable", reason: configError }

    // The engine is not in this build: the switch is not shown at all, whatever else happened.
    const unavailable = kit?.status()

    if (unavailable?.state === "unavailable") return unavailable

    if (failure) return { state: "error", reason: failure }

    if (!enabled) return { state: "off" }

    const opening = earGate(gate())

    if (!opening.open) return { state: "paused", reason: opening.reason! }

    const current = kit?.status()

    if (!current) return { state: "unavailable", reason: "The ear is not available." }

    // Loaded and waiting for the next listen is the moment before it listens.
    return current.state === "ready" ? { state: "loading" } : current
  }

  const state = (): EarState => ({ enabled, status: status(), credit: config?.credit ?? "" })

  const notify = () => options.onChange(state())

  const onEvent = (event: KwsEvent) => {
    if (event.type === "error") {
      if (!earGate(gate()).open) return

      failure = event.message
      enabled = false
      kit?.stop()
      notify()

      return
    }

    if (!earGate(gate()).open || !hitAllowed(lastHit, Date.now())) return

    lastHit = Date.now()
    options.onHeard()
  }

  const sync = () => {
    const opening = earGate(gate())

    if (!kit || !opening.open) {
      starting = undefined
      kit?.stop()
      notify()

      return
    }

    if (starting) {
      notify()

      return
    }

    if (kit.status().state === "listening") {
      notify()

      return
    }

    // A listen that ended while a newer one was in flight must not clear the newer one's place.
    const attempt = kit.listen(onEvent).then(
      () => {
        if (starting === attempt) starting = undefined
        notify()
      },
      (error) => {
        if (starting === attempt) starting = undefined

        // The switch went off or something else took the microphone while it was starting.
        if (!earGate(gate()).open) return notify()

        failure = error instanceof Error ? error.message : String(error)
        enabled = false
        kit.stop()
        notify()
      },
    )

    starting = attempt

    notify()
  }

  const unsubscribe = kit?.onStatus(notify)

  /** One window says whether a talk is open in it: the ear stays closed while any window has one. */
  const setTalking = (active: boolean, window = 0) => {
    if (hold(talkers, window, active)) sync()
  }

  /** One window says whether a dictation is open in it. */
  const setDictating = (active: boolean, window = 0) => {
    if (hold(dictaters, window, active)) sync()
  }

  /** Rho's own reading closes the ear, and keeps it closed until the sound has left the speaker. */
  const setReading = (active: boolean, window = 0) => {
    if (active) {
      clearTimeout(readingTimer)
      readingTimer = undefined
      readingTail = false

      if (hold(readers, window, true)) sync()

      return
    }

    if (!hold(readers, window, false)) return

    // Another window is still reading.
    if (readers.size) return sync()

    readingTail = true
    readingTimer = setTimeout(() => {
      readingTimer = undefined
      readingTail = false
      sync()
    }, READING_TAIL_MS)
    readingTimer.unref?.()
    sync()
  }

  /** A window that went away holds nothing any more: its talk, its dictation and its reading are over. */
  const forget = (window: number) => {
    setTalking(false, window)
    setDictating(false, window)
    setReading(false, window)
  }

  return {
    state,
    setEnabled(on: boolean) {
      if (enabled === on) return state()

      // The engine is not in this build: nothing to turn on, and the switch is not shown.
      if (on && status().state === "unavailable") {
        enabled = false
        notify()

        return state()
      }

      enabled = on
      failure = undefined

      if (!on) {
        starting = undefined
        kit?.close()
        notify()

        return state()
      }

      sync()

      return state()
    },
    setTalking,
    setDictating,
    setLocked(next: boolean) {
      if (locked === next) return

      locked = next
      sync()
    },
    setAsleep(next: boolean) {
      if (asleep === next) return

      asleep = next
      sync()
    },
    setReading,
    forget,
    /** 16-bit mono sound at 16 kHz. Dropped unless the ear is open right now. */
    hear(bytes: Uint8Array) {
      if (!kit || !earGate(gate()).open) return

      const samples = Float32Array.from(
        new Int16Array(bytes.slice().buffer, 0, bytes.byteLength >> 1),
        (value) => value / 32768,
      )

      kit.hear(samples)
    },
    fail(reason: string) {
      failure = reason
      enabled = false
      starting = undefined
      kit?.close()
      notify()

      return state()
    },
    close() {
      clearTimeout(readingTimer)
      readingTimer = undefined
      readingTail = false
      talkers.clear()
      dictaters.clear()
      readers.clear()
      starting = undefined
      unsubscribe?.()
      kit?.close()
    },
  }
}
