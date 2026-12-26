/**
 * The RHOBEAR sign-in this computer already has, lent to the voice. Core keeps the account's inference key in the
 * operating system's credential store; this reads it in the main process, only when something is about to be read
 * aloud. Nothing is minted or changed here, and the window never sees the key.
 */
export type VoiceAccount = {
  /** The cloud that issued a sign-in with an inference key; undefined when there is none. Reads no secret. */
  cloud(): string | undefined
  /** The account's inference key, the cloud that issued the sign-in, and where that cloud says the key is used. */
  key(): Promise<{ key: string; cloud: string; baseUrl: string } | undefined>
}

export async function rhobearAccount(): Promise<VoiceAccount> {
  // Loaded here, after startup has set the XDG directories core reads its paths from.
  const { readCloudCredential, readCloudSession, rhoHome } = await import("@openrho/core/rho/session")
  const { inferenceKeyId, readInferenceKey } = await import("@openrho/core/rho/inference")
  const { systemVault } = await import("@openrho/core/rho/credential-vault")

  return {
    cloud() {
      try {
        const session = readCloudSession()

        return session && inferenceKeyId(session, rhoHome()) ? session.url : undefined
      } catch {
        return undefined
      }
    },
    async key() {
      const vault = systemVault()
      const session = await readCloudCredential(vault)

      if (!session) return undefined
      const found = await readInferenceKey(session, vault, rhoHome())

      return found ? { key: found.token, cloud: session.url, baseUrl: found.baseUrl } : undefined
    },
  }
}
