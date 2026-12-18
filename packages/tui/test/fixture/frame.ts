import { CodeRenderable, type Renderable } from "@opentui/core"
import type { TestRendererSetup, TestWaitForOptions } from "@opentui/core/testing"

// Markdown and code paint nothing until the shared tree-sitter worker answers. That round trip is
// not tied to frames, so a plain waitForFrame can spend its whole pass budget while text is still
// pending on a loaded runner. Awaiting in-flight highlights inside the predicate keeps the passes
// for render-driven work.
export function waitForHighlightedFrame(
  setup: Pick<TestRendererSetup, "renderer" | "waitForFrame">,
  predicate: (frame: string) => boolean,
  options?: TestWaitForOptions,
) {
  return setup.waitForFrame(async (frame) => {
    if (predicate(frame)) return true
    await Promise.all(highlighting(setup.renderer.root).map((node) => node.highlightingDone))
    return false
  }, options)
}

function highlighting(node: Renderable): CodeRenderable[] {
  return [
    ...(node instanceof CodeRenderable && node.isHighlighting ? [node] : []),
    ...node.getChildren().flatMap(highlighting),
  ]
}

// rho's toasts float over the top right, where the newest prompt sits. A click dismisses one, so a test that counts
// or anchors on prompt rows can see them again.
export async function dismissToast(setup: Pick<TestRendererSetup, "captureCharFrame" | "mockMouse" | "waitForFrame">) {
  const lines = setup.captureCharFrame().split("\n")
  const y = lines.findIndex((line) => /┃ {2}.* {2}x {2}┃/.test(line))
  if (y < 0) return setup.captureCharFrame()
  await setup.mockMouse.click(lines[y]!.lastIndexOf(" x ") + 1, y)
  return setup.waitForFrame((frame) => !/ {2}x {2}┃/.test(frame))
}
