import type { Player } from './audio-player.js';
export type ListenWords = {
  listen: string; play: string; pause: string; again: string; stop: string; back: string; forward: string;
  speed: (rate: number) => string; making: string; notYet: string; starting: string; failed: string;
};
export type ListenOptions = {
  /** Called on the press: start the voice and give its player at once. Nothing given: the bar stays shut. */
  open?: () => Player | null | undefined;
  words?: Partial<ListenWords>;
  reduced?: boolean;
};
export function mount(el: Element, options?: ListenOptions): { update(options: ListenOptions): void; destroy(): void };
export function clock(seconds: number): string;
