/**
 * Whether this machine would draw the dots with its processor, which costs whole cores at rest. Chromium then refuses a
 * context asked for without that cost. The probe's context is let go at once: a page only has a few of them.
 */
export function softwareDrawn(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: true })

  context?.getExtension("WEBGL_lose_context")?.loseContext()

  return !context
}
