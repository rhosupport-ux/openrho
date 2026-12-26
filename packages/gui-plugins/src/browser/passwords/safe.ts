// The computer's own safe and the one file in the app's folder. Both load Electron only when they are first used.
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import type { Safe, SafeFile } from "./store"

export const systemSafe: Safe = {
  async available() {
    const { safeStorage } = await import("electron")

    // Without a keyring Chromium falls back to a key that is written in its source: that is no safe.
    if (process.platform === "linux" && ["basic_text", "unknown"].includes(safeStorage.getSelectedStorageBackend())) return false

    return safeStorage.isAsyncEncryptionAvailable()
  },
  async seal(text) {
    const { safeStorage } = await import("electron")

    return safeStorage.encryptStringAsync(text)
  },
  async open(sealed) {
    const { safeStorage } = await import("electron")

    return (await safeStorage.decryptStringAsync(Buffer.from(sealed))).result
  },
}

/** The guard knows this name as a key file (core/src/guard/place.ts), so an agent's command that names it is asked about. */
const NAME = "logins.json"

const place = async () => {
  const { app } = await import("electron")

  return path.join(app.getPath("userData"), "browser-passwords")
}

export const systemFile: SafeFile = {
  read: async () =>
    readFile(path.join(await place(), NAME)).catch((cause: NodeJS.ErrnoException) => {
      if (cause.code === "ENOENT") return undefined
      throw cause
    }),
  // Written beside it and moved over it, so a crash leaves the old file or the new one, never half of one.
  async write(sealed) {
    const directory = await place()
    await mkdir(directory, { recursive: true, mode: 0o700 })
    const next = path.join(directory, `${NAME}.new`)
    await writeFile(next, sealed, { mode: 0o600, flush: true })
    await rename(next, path.join(directory, NAME))
  },
  remove: async () => rm(await place(), { recursive: true, force: true }),
}
