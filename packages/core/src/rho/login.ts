import type { Fetch } from "./device"
import type { CredentialVault } from "./credential-vault"
import { startDeviceSignIn } from "./device"
import { commitCloudCredential, type CloudSession, type RevokeSession } from "./session"

/** Keep one approved session, and end any new session that could not be kept. */
export async function completeSignIn(
  credential: { url: string; email: string; token: string; signedInAt: string },
  vault: CredentialVault,
  home: string,
  revoke: RevokeSession,
): Promise<
  | { result: "kept" }
  | { result: "present"; current: CloudSession; ended: boolean }
  | { result: "failed"; ended: boolean; pending: boolean }
> {
  const end = () => revoke(credential.url, credential.token).catch(() => false)
  try {
    const result = await commitCloudCredential(credential, vault, home, revoke)
    if (result.result === "kept") return result
    return { ...result, ended: await end() }
  } catch (error) {
    return { result: "failed", ended: await end(), pending: (error as { pending?: unknown })?.pending === true }
  }
}

/** Check secure storage before asking someone to approve a new device. */
export async function beginSignIn(
  cloud: string,
  ask: { email: string; label: string; client: string },
  vault: CredentialVault,
  send: Fetch = fetch,
) {
  const problem = await vault.available()
  if (problem) throw new Error(`Secure credential storage is unavailable (${problem})`)
  return startDeviceSignIn(cloud, ask, send)
}
