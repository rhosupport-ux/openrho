/** Speaking instead of typing, as the desktop app offers it: on this computer, or through RHOBEAR when signed in. */
export type DictationSource = "local" | "rhobear"

/** What listens: also a maker the person has a key for, which the window asks itself. */
export type DictationEar = DictationSource | "own"

export type DictationLocalState =
  | { state: "unavailable" | "error"; reason: string }
  | { state: "needs_download"; bytes: number }
  | { state: "downloading"; done: number; total: number }
  | { state: "ready" }

export type DictationState = {
  /** What a dictation started now would use. */
  source: DictationEar
  /** RHOBEAR transcription can be used: by the sign-in or a saved RHOBEAR key. */
  hostedReady: boolean
  credit: string
  local: DictationLocalState
  /** Silero always runs locally, including when hosted hearing supplies the words. */
  turn: { credit: string; local: DictationLocalState }
}

export type DictationEvent =
  | { type: "speech"; speaking: boolean }
  | { type: "words"; settled: string; live: string }
  | { type: "done"; text: string }
  | { type: "error"; message: string }

export type DictationTurnSettings = {
  /** Silero speech probability needed to count as speech. */
  threshold: number
  /** Quiet time that ends this turn, in milliseconds. */
  pauseMs: number
  /** Minimum speech before a cut-in, in milliseconds. */
  interruptMs: number
}

export type DictationPlatform = {
  state(): Promise<DictationState>
  choose(source: DictationSource): Promise<DictationState>
  /** Fetches the model for this computer; settles when it is there, was cancelled, or failed (see `state`). */
  download(): Promise<void>
  cancelDownload(): Promise<void>
  /** Starts a dictation; its id. Silero settings also end the turn and allow immediate cut-in. */
  start(settings?: DictationTurnSettings): Promise<number>
  /** 16-bit mono sound at 16 kHz. */
  hear(id: number, samples: Uint8Array<ArrayBuffer>): Promise<void>
  finish(id: number): Promise<void>
  cancel(id: number): Promise<void>
  /** The next thing that happened; undefined once the dictation is over. */
  next(id: number): Promise<DictationEvent | undefined>
}
