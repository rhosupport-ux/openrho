import { expect, test } from "bun:test"
import { hasGraphicsCard } from "./drawing"

const context = (renderer: string, extension = true) => ({
  RENDERER: 1,
  getExtension: () => (extension ? { UNMASKED_RENDERER_WEBGL: 2 } : null),
  getParameter: (name: number) => (name === 2 ? renderer : "WebKit WebGL"),
})

test("the moving orb is only for a computer whose graphics card draws it", () => {
  const slow = [
    "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)",
    "ANGLE (Microsoft, Microsoft Basic Render Driver (0x0000008C) Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "ANGLE (Mesa, llvmpipe (LLVM 17.0.6, 256 bits), OpenGL 4.5)",
  ]
  const fast = [
    "ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)",
    "ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)",
  ]
  expect(slow.map((name) => hasGraphicsCard(context(name)))).toEqual([false, false, false])
  expect(fast.map((name) => hasGraphicsCard(context(name)))).toEqual([true, true])
  expect(hasGraphicsCard(null)).toBe(false)
  // It does not say what draws: the browser's own check already let it through.
  expect(hasGraphicsCard(context("", false))).toBe(true)
})
