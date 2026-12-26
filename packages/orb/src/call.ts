/**
 * The OpenRho that takes the orb's calls: the one the orb was started from (`--orb`), or the one named in ORB_APP. A
 * call runs in the app, which has the ears and the voice; the orb's own window is a web page and has neither.
 */
export function openrho(input: { argv: readonly string[]; execPath: string; env: Record<string, string | undefined> }) {
  if (input.env.ORB_APP) return input.env.ORB_APP
  if (!input.argv.includes("--orb")) return
  return input.env.APPIMAGE ?? input.execPath
}
