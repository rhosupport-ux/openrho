/**
 * The player behind the Listen bar: createAudioPlayer() in rhobear-design, parts/listen-bar/audio-player.js. It keeps
 * every piece, so the person can pause, go back and go forward; this window only makes the pieces.
 */
export type PlayerState = {
  status: "idle" | "loading" | "playing" | "paused" | "ended" | "error" | "closed"
  /** Seconds from the start: where it is, and how much is made. */
  position: number
  made: number
  /** Known once nothing more is coming. */
  length: number | null
  rate: number
  /** The place asked for, while it is not made yet. */
  waitingFor: number | null
  error: string | null
}

export type Player = {
  /** 16-bit mono sound, as the voice host hands it over. */
  add(piece: { samples: Uint8Array; sampleRate: number }): void
  end(): void
  fail(message: string): void
  play(): void
  pause(): void
  /** Forward, or back when negative. */
  seek(seconds: number): void
  rate(speed: number): void
  /** How loud it is now, 0 to 1. */
  level(): number
  on(listener: (state: PlayerState) => void): () => void
  state(): PlayerState
  destroy(): void
}
