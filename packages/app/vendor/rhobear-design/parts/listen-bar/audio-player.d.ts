export type PlayerState = {
  status: 'idle' | 'loading' | 'playing' | 'paused' | 'ended' | 'error' | 'closed';
  /** Seconds from the start: where it is, and how much is made. */
  position: number;
  made: number;
  /** Known once nothing more is coming. */
  length: number | null;
  rate: number;
  /** The place asked for, while it is not made yet. */
  waitingFor: number | null;
  /** What the voice said when it failed; '' when the sound itself failed: say your own words then. */
  error: string | null;
  /** The browser's own words for that, for a log. */
  reason?: string | null;
};
export type Player = {
  /** 16-bit mono sound of any length, as the voice hands it over; a piece may end in the middle of a sample. */
  add(piece: { samples: Uint8Array; sampleRate: number }): void;
  /** Nothing more comes. */
  end(): void;
  fail(message?: string): void;
  play(): void;
  pause(): void;
  /** Forward, or back when negative. */
  seek(seconds: number): void;
  rate(speed: number): void;
  /** How loud it is now, 0 to 1. */
  level(): number;
  state(): PlayerState;
  on(listener: (state: PlayerState) => void): () => void;
  destroy(): void;
};
export function createAudioPlayer(options?: { audio?: HTMLAudioElement }): Player;
export function quietest(samples: Int16Array, sampleRate: number): number;
