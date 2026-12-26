type Context = {
  readonly RENDERER: number
  getExtension(name: "WEBGL_debug_renderer_info"): { readonly UNMASKED_RENDERER_WEBGL: number } | null
  getParameter(name: number): unknown
}

// These draw 3D with the processor. At 60 frames a second the orb would take all of it.
const PROCESSOR = /swiftshader|basic render|llvmpipe|softpipe|software/i

/** Whether a graphics card draws this 3D context. */
export function hasGraphicsCard(gl: Context | null) {
  if (!gl) return false
  const info = gl.getExtension("WEBGL_debug_renderer_info")

  return !PROCESSOR.test(String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)))
}
