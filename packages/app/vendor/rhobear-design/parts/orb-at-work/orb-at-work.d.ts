export type OrbState = 'thinking' | 'tool' | 'searching' | 'writing' | 'waiting' | 'done' | 'failed'
  | 'listening' | 'speaking' | 'interrupted' | 'muted';
export type OrbOptions = {
  state?: OrbState;
  /** In pixels of the page: 16 to 32 beside a word, 132 for a call. */
  size?: number;
  /** How many tools this turn has used; each new one lights a ball. */
  tools?: number;
  /** The microphone is off. Listening becomes "Muted"; every other movement goes on, struck through. */
  muted?: boolean;
  /** How loud the voice is now, 0 to 1. Send it alone, as often as you like: update({ level }). */
  level?: number;
  /** How fast it moves: 1 as drawn, less under a hand. Send it alone, like level. */
  pace?: number;
  /** What it says for this step ("Reading login.css"). Nothing given: the state's own word. */
  word?: string;
  /** The states' words in another language. */
  words?: Partial<Record<OrbState, string>>;
  /** false: the word is only read out. With reduced motion it is shown all the same. */
  label?: boolean;
  still?: boolean;
  reduced?: boolean;
};
export function mount(el: Element, options?: OrbOptions): { update(options: OrbOptions): void; destroy(): void };
