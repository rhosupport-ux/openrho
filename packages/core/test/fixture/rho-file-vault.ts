import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { CredentialVault } from "../../src/rho/credential-vault"

/** A file-backed test vault shared by OAuth processes; production still uses the OS credential vault. */
export function rhoFileVault(root: string): CredentialVault {
  const file = (account: string) => join(root, `${account}.secret`)
  const read = async (account: string) => {
    try { return await readFile(file(account), "utf8") }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null
      throw error
    }
  }
  return {
    available: async () => null,
    get: read,
    probe: read,
    set: async (account, secret) => {
      await mkdir(root, { recursive: true })
      const temporary = `${file(account)}.${process.pid}.tmp`
      await writeFile(temporary, secret, { mode: 0o600 })
      await rename(temporary, file(account))
    },
    delete: async (account) => { await rm(file(account), { force: true }) },
  }
}
