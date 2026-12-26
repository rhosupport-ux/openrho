export interface MotionOptions {
  reduced?: boolean
}
export interface MotionResult {
  finished: Promise<unknown>
  cancel(): void
}
export function prefersReduced(opts?: MotionOptions): boolean
export function numberPop(
  el: HTMLElement,
  value: string | number,
  opts?: MotionOptions & { from?: string | number; direction?: "up" | "down" },
): MotionResult
export function textSwap(el: HTMLElement, text: string, opts?: MotionOptions): MotionResult
export const motion: {
  readonly duration: Readonly<Record<"fill" | "instant" | "quick" | "enter" | "base" | "pop", number>>
}
export function spring(name: "bouncy" | "soft"): { easing: string; duration: number }
