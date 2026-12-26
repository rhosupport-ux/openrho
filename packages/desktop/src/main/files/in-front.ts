// AllowSetForegroundWindow's ASFW_ANY, -1 as a DWORD: which Explorer process answers is not known beforehand.
const ASFW_ANY = -1

let native: Promise<() => void> | undefined

/**
 * Opens something in another program so that its window lands in front of ours. Windows lets only the program the
 * person just used come forward, and Explorer answers from a process of its own, so without this its window stays
 * behind. The right that is passed on ends at the person's next click or key. Whatever fails here, it still opens.
 */
export async function inFront<T>(
  open: () => T | Promise<T>,
  platform: NodeJS.Platform = process.platform,
  grant: () => Promise<void> = grantForeground,
) {
  if (platform === "win32") await grant().catch(() => undefined)

  return open()
}

async function grantForeground() {
  native ??= loadNative()
  const allow = await native
  allow()
}

async function loadNative() {
  const ffi = await import("ffi-rs")
  // A KnownDLL loaded from System32; never a path from the environment.
  ffi.open({ library: "oc-in-front-user32", path: "user32.dll" })

  return () => {
    ffi.load({
      library: "oc-in-front-user32",
      funcName: "AllowSetForegroundWindow",
      retType: ffi.DataType.I32,
      paramsType: [ffi.DataType.I32],
      paramsValue: [ASFW_ANY],
    })
  }
}
