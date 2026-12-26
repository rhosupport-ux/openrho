import { access, copyFile } from "node:fs/promises"

// The uninstaller is made while the installer is packed, so signing the app before and the installer after leaves it
// unsigned on people's computers. No key goes to the machine that packs: with OPENRHO_UNINSTALLER=<file>, the first
// pack writes the uninstaller to that file, it is signed where the key is, and the second pack puts it in.
export function uninstallerHook(file = process.env.OPENRHO_UNINSTALLER) {
  if (!file) return

  return async (input: { readonly path: string }) => {
    // electron-builder also asks for the finished installer, which is signed afterwards.
    if (!input.path.endsWith("__uninstaller.exe")) return
    const signed = await access(file).then(
      () => true,
      () => false,
    )
    if (signed) return copyFile(file, input.path)
    return copyFile(input.path, file)
  }
}
