/** "Hey Rho", as the desktop app hears it. Nothing heard leaves this computer. */

export type EarPauseReason = "talking" | "dictating" | "locked" | "reading"

export type EarStatus =
  | { state: "off" }
  /** The switch is on, but a talk, dictation, the lock or a reading has the microphone. */
  | { state: "paused"; reason: EarPauseReason }
  | { state: "unavailable" | "error"; reason: string }
  | { state: "needs_download"; bytes: number }
  | { state: "downloading"; done: number; total: number }
  | { state: "loading" }
  | { state: "listening" }

export type EarState = {
  enabled: boolean
  status: EarStatus
  credit: string
}

export type EarReply = { state?: EarState; error?: string }

export type EarPlatform = {
  state(): Promise<EarState>
  /** The switch. Turning it on fetches the model once and opens the ear when nothing else holds the microphone. */
  setEnabled(enabled: boolean): Promise<EarReply>
  /** A live talk opened or ended. */
  setTalking(active: boolean): Promise<void>
  /** This window's reading is sounding, or its last piece has been played. */
  setReading(active: boolean): Promise<void>
  /** 16-bit mono sound at 16 kHz. */
  hear(samples: Uint8Array<ArrayBuffer>): Promise<void>
  /** The microphone could not open, or the ear failed in another way. The switch goes back. */
  fail(reason: "microphone" | string): Promise<EarReply>
  onState(listener: (state: EarState) => void): () => void
  /** A keyword was heard. The window has already come forward. */
  onHeard(listener: () => void): () => void
}
