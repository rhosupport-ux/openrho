/** How a backdrop looks. Checked by the engine itself, which throws on a wrong one. */
export interface Recipe {
  readonly id: string
  readonly name: string
  readonly words: string
  readonly sky: { readonly colors: readonly string[]; readonly veils?: readonly number[] }
}

export interface Backdrop {
  show(recipe: Recipe): void
  /** Boxes in the canvas's own pixels, at most 16: the dots of the rings grow small and fade round them. */
  clear(boxes: readonly { readonly x: number; readonly y: number; readonly width: number; readonly height: number }[]): void
  stop(): void
}

export function atNight(recipe: Recipe): Recipe

export function backdrop(
  canvas: HTMLCanvasElement,
  recipe: Recipe,
  options?: { readonly host?: HTMLElement; readonly still?: boolean },
): Backdrop
