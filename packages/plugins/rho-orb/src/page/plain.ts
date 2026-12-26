import type { OrbPhase } from "../shared"

/**
 * The orb for a computer without a graphics card: a still of its own drawing for each state, so it takes no processor
 * time. Everything else works the same.
 */
export function createPlainOrb(canvas: HTMLCanvasElement) {
  canvas.className = "plain"
  canvas.dataset.phase = "idle"

  return {
    state: (phase: OrbPhase) => void (canvas.dataset.phase = phase),
    level: (value: number) => canvas.style.setProperty("--level", String(value)),
    visible() {},
  }
}
