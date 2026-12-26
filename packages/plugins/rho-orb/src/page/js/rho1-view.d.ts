/** What orb.ts uses of the orb's own drawing code (rho1-view.js, copied unmodified; see ../PINNED). */
export function createOrb(canvas: HTMLCanvasElement): {
  state(value: "idle" | "listening" | "thinking" | "speaking"): void
  /** How loud the voice is now, 0 to 1. */
  level(value: number): void
  visible(on: boolean): void
}
