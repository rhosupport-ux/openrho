import { accountAsked } from "./account-asked"
import { accountServers, createInferenceKey, inferenceCredit, inferenceKeys, mcpUsage, revokeInferenceKey } from "./account"
import { systemVault, VaultUnavailable, type CredentialVault } from "./credential-vault"
import type { Fetch } from "./device"
import { inferenceKeyId } from "./inference"
import { forgetMachine, readMachine } from "./machine"
import { readRemoteSetting, writeRemoteSetting } from "./remote"
import { readCloudCredential, readCloudSession, readCloudSessionState, rhoHome, type CloudSession } from "./session"
import { cloudBase } from "./device"
import { cloudProfile, deviceProfile, ProfileRouteMissing, saveDeviceProfile } from "./profile"
import type { Fields } from "@opencode/schema/rho-profile"
import { createHash } from "node:crypto"

type Dependencies = { home: string; vault: CredentialVault; send?: Fetch }

/** How long the account row waits for the secret store before it names the saved session. */
const ACCOUNT_WAIT_MS = 1_000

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
  const profileCredential = async () => {
    const session = await readCloudCredential(deps.vault, deps.home)
    if (!session && readCloudSessionState(deps.home).status !== "absent") {
      throw new Error("Your RHOBEAR session needs to be signed in again")
    }
    return session
  }
  return {
    /** Who is signed in here, for the app's account row. No token and no cloud call. */
    account: async () => {
      const session = readCloudSession(deps.home)
      if (!session) return null
      // Only a secret that is confirmed gone means signed out. A store that is slow or does not answer is not: the saved
      // session already says who it is, and the side bar must not offer a sign-in that has just been made.
      const read = readCloudCredential(deps.vault, deps.home).then(
        (credential) => (credential ? { email: credential.email } : null),
        (error) => {
          if (error instanceof VaultUnavailable) return { email: session.email }
          throw error
        },
      )
      const slow = Promise.withResolvers<{ email: string }>()
      const timer = setTimeout(() => slow.resolve({ email: session.email }), ACCOUNT_WAIT_MS)
      return Promise.race([read, slow.promise]).finally(() => clearTimeout(timer))
    },
    profile: async () => {
      const session = await profileCredential()
      const device = deviceProfile(deps.home)
      if (!session) return { account: null, profile: device, device: null }
      try {
        return { account: accountOf(session), profile: await cloudProfile(session.url, session.token, deps.send ?? fetch), device }
      } catch (error) {
        if (error instanceof ProfileRouteMissing) return null
        throw error
      }
    },
    setProfile: async (account: string | null, revision: string | null, fields: Fields | null) => {
      const session = await profileCredential()
      if (account !== (session ? accountOf(session) : null)) throw new Error("The signed-in account changed. Load your answers again.")
      if (!session) return { account, profile: saveDeviceProfile(deps.home, revision, fields), device: null }
      const body = { app: "openrho", revision }
      let update: Fields | null = null
      if (fields) {
        const { role_other, ...selected } = fields
        update = fields.role === "other" ? { ...selected, role_other: role_other?.trim() || null } : selected
      }
      const profile = await cloudProfile(session.url, session.token, deps.send ?? fetch, update ? "PUT" : "DELETE",
        update ? { ...update, ...body } : { revision })
      return { account, profile, device: deviceProfile(deps.home) }
    },
    discardDeviceProfile: async (revision: string) => {
      saveDeviceProfile(deps.home, revision, null)
      return null
    },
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
    credit: () => {
      accountAsked()
      return signedIn(async (cloud, session) => ({ balanceUsd: await inferenceCredit(cloud, session, deps.send) }))
    },
    mcp: () => signedIn((cloud, session) => mcpUsage(cloud, session, deps.send)),
    servers: () => signedIn(async (cloud, session) => ({ servers: await accountServers(cloud, session, deps.send) })),
    /** This computer as one of the account's computers: the switch, which computer it is, and whether it is online. */
    remote,
    /** Off closes the relay socket (the running server reads the switch); on connects again as the same computer. */
    setRemote: async (enabled: boolean) => {
      if (!(await readCloudCredential(deps.vault, deps.home))) return null
      writeRemoteSetting(deps.home, { enabled })
      return remote()
    },
    /** Remove this computer from the account and turn remote control off, so it does not register again. */
    removeComputer: async () => {
      const credential = await readCloudCredential(deps.vault, deps.home)
      if (!credential) return null
      writeRemoteSetting(deps.home, { enabled: false })
      return { removed: await forgetMachine(credential, deps.vault, deps.home, deps.send) }
    },
  }

  async function remote() {
    const credential = await readCloudCredential(deps.vault, deps.home)
    if (!credential) return null
    const setting = readRemoteSetting(deps.home)
    const machine = readMachine(credential, deps.home)
    let online: boolean | null = null
    if (machine) {
      try {
        const response = await (deps.send ?? fetch)(`${cloudBase(credential.url)}/v1/machines/${encodeURIComponent(machine.id)}`, {
          headers: { authorization: `Bearer ${credential.token}` }, redirect: "error", signal: AbortSignal.timeout(15_000),
        })
        const body = response.ok ? ((await response.json()) as { machine?: { online?: unknown } }) : undefined
        online = response.status === 404 ? false : typeof body?.machine?.online === "boolean" ? body.machine.online : null
      } catch { online = null }
    }
    return {
      enabled: setting.enabled,
      removed: setting.removed === true,
      machine: machine ? { id: machine.id, name: machine.name } : null,
      online,
    }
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
