import { accountServers, createInferenceKey, inferenceCredit, inferenceKeys, mcpUsage, revokeInferenceKey } from "./account"
import { systemVault, type CredentialVault } from "./credential-vault"
import type { Fetch } from "./device"
import { inferenceKeyId } from "./inference"
import { readCloudCredential, rhoHome, type CloudSession } from "./session"
import { cloudBase } from "./device"
import { createHash } from "node:crypto"

type Dependencies = { home: string; vault: CredentialVault; send?: Fetch }

/**
 * What the desktop's API, MCPs and Servers panels read from the RHOBEAR account. Core holds the account session and
 * makes every call with it; the app only ever sees these answers. Each read is null while signed out.
 */
export function makeRhoPanels(deps: Dependencies) {
  // Each call reads the credential once and uses that one snapshot for every step, its account included.
  const signedIn = async <T>(run: (cloud: string, session: string, account: string) => Promise<T>) => {
    const credential = await readCloudCredential(deps.vault, deps.home)
    return credential ? run(credential.url, credential.token, accountOf(credential)) : null
  }
  const appKey = async () => {
    const credential = await readCloudCredential(deps.vault, deps.home)
    return credential ? inferenceKeyId(credential, deps.home) : undefined
  }
  return {
    keys: async () => {
      // An unreadable record only loses the "This app" tag here; revoking stays refused below.
      const app = await appKey().catch(() => undefined)
      return signedIn(async (cloud, session, account) => {
        const { keys, complete } = await inferenceKeys(cloud, session, deps.send)
        return { account, complete, keys: keys.map((key) => ({ ...key, app: key.id === app })) }
      })
    },
    /** The new key is in this answer only: the cloud keeps a hash, and nothing here stores it. */
    createKey: (label: string) =>
      signedIn(async (cloud, session, account) => {
        const created = await createInferenceKey(cloud, session, label.trim(), deps.send)
        return { id: created.id, token: created.token, baseUrl: created.baseUrl, account }
      }),
    /**
     * Revoking the key this app chats with would stop its chats, so it is refused here. A revoke bound to the account
     * that made the key (`account`, from its creation) is refused without a cloud call while another is signed in:
     * that account's 404 would say nothing about the key.
     */
    revokeKey: async (id: string, account?: string) => {
      const app = await appKey().catch(() => {
        throw new Error("This app's key record can't be read, so it can't tell which key this app uses")
      })
      if (id === app) throw new Error("This app's own key can't be revoked here")
      return signedIn(async (cloud, session, current) =>
        account !== undefined && account !== current
          ? { revoked: false, otherAccount: true }
          : { revoked: await revokeInferenceKey(cloud, session, id, deps.send) },
      )
    },
    credit: () => signedIn(async (cloud, session) => ({ balanceUsd: await inferenceCredit(cloud, session, deps.send) })),
    mcp: () => signedIn((cloud, session) => mcpUsage(cloud, session, deps.send)),
    servers: () => signedIn(async (cloud, session) => ({ servers: await accountServers(cloud, session, deps.send) })),
  }
}

/**
 * Which RHOBEAR account a session is, as an opaque id: its cloud and email, which stay the same across sign-ins,
 * hashed so that no answer carries either. Never the session token.
 */
function accountOf(session: Pick<CloudSession, "url" | "email">) {
  return createHash("sha256")
    .update(`${cloudBase(session.url)}\n${session.email.trim().toLowerCase()}`)
    .digest("hex")
    .slice(0, 32)
}

export const RhoPanels = makeRhoPanels({ home: rhoHome(), vault: systemVault({ home: rhoHome() }) })
