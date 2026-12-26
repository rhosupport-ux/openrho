export type SymbolState = 'done' | 'pr-open' | 'merged' | 'needs-you' | 'sleeps' | 'works' | 'broke-off';
export type SymbolOptions = {
  /** 'unknown' draws nothing: a guess is worse than no symbol. */
  state?: SymbolState | 'unknown';
  /** In pixels of the page. Up to 19 a simpler drawing is used. */
  size?: number;
  still?: boolean;
  reduced?: boolean;
};
export const states: SymbolState[];
/** The words beside it carry the meaning; the symbol is hidden from a screen reader. */
export function mount(el: Element, options?: SymbolOptions): { update(options: SymbolOptions): void; play(): void; destroy(): void };
