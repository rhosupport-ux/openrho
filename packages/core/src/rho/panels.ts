import { createHash } from "node:crypto"
import { accountAsked } from "./account-asked"
import { ownedNow, startCheckout, type BuyItem, type Order } from "./buy"
import {
  accountComputers,
  accountServerOrder,
  accountIdOf,
  accountServers,
  accountCredit,
  CloudRefusal,
  createInferenceKey,
  inferenceKeys,
  mcpUsage,
  revokeInferenceKey,
  sendModelFeedback,
} from "./account"
import { computerCall, computerID, type ComputerCall } from "./computers"
import { accountThinking, changeAccountSettings, type Thinking } from "./account-settings"
import { deskrhoCard, deskrhoOpen, deskrhoSwitch } from "./deskrho"
import { systemVault, VaultUnavailable, type CredentialVault } from "./credential-vault"
import type { Fetch } from "./device"
import { callTool, otherAccount, toolStates, type ToolCall } from "./tools"
import { GuardPurse } from "../guard/purse"
import { Effect } from "effect"
import { deleteVoiceClone, makeVoiceClone, voiceCloneSample, voiceClones, type NewVoice } from "./voice-clones"
import { inferenceKeyId, readInferenceKey } from "./inference"
import { installationID } from "./computer-id"
import { FreeChat } from "./free-chat"
import { forgetMachine, readMachine } from "./machine"
import { modelsFailed } from "./models-read"
import { OneKey } from "./one-key"
import { drawPictures } from "./picture"
import { chatsLetIn, letChatIn, oldWayGone, readRemoteSetting, toldOldWay, writeRemoteSetting } from "./remote"
import { readCloudCredential, readCloudSession, readCloudSessionState, rhoHome, type CloudSession } from "./session"
import { cloudBase } from "./device"
import { cloudProfile, deviceProfile, ProfileRouteMissing, saveDeviceProfile } from "./profile"
import type { Fields } from "@openrho/schema/rho-profile"
import { pagesFor, sharePageAt, takeBackPageFrom } from "./pages"

type Dependencies = { home: string; vault: CredentialVault; send?: Fetch }

/** How long the account row waits for the secret store before it names the saved session. */
const ACCOUNT_WAIT_MS = 1_000

/**
 * What the desktop's API, MCPs and Servers panels read from the RHOBEAR account. Core holds the account session and
 * makes every call with it; the app only ever sees these answers. Each read is null while signed out.
 */
export function makeRhoPanels(deps: Dependencies) {
  // Each call reads the credential once and uses that one snapshot for every step, its account included.
  const signedIn = async <T>(run: (cloud: string, session: string, account: string, email: string) => Promise<T>) => {
    const credential = await readCloudCredential(deps.vault, deps.home)
    return credential ? run(credential.url, credential.token, accountIdOf(credential), credential.email) : null
  }
  // A 401 means the saved session is no longer accepted: the app asks for a sign-in, as it does when none is saved.
  const signedInAgain = async <T>(run: (cloud: string, session: string, account: string) => Promise<T>) =>
    signedIn(run).catch((error: unknown) => {
      if (error instanceof CloudRefusal && error.status === 401) return null
      throw error
    })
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
  /** Free chat is counted on the key this app chats with. Null while signed out or before the key is there. */
  const withKey = async <T>(run: (key: { baseUrl: string; token: string }, sessionId: string) => Promise<T>) => {
    const credential = await readCloudCredential(deps.vault, deps.home)
    const key = credential && (await readInferenceKey(credential, deps.vault, deps.home))
    return key ? run(key, credential.sessionId) : null
  }
  return {
    /** What is left of this month's free chat; null as well while it is switched off. */
    freeChat: () =>
      withKey(async (key, sessionId) => {
        const state = await FreeChat.read(key, deps.send)
        FreeChat.remember(sessionId, state)
        return state
      }),
    /** Where the card is checked for free chat. Nothing is charged there. */
    freeChatCard: () => withKey((key) => FreeChat.card(key, installationID(deps.home), deps.send)),
    /** Who is signed in here, and whether their models could not be read. No token and no cloud call. */
    account: async () => {
      const session = readCloudSession(deps.home)
      if (!session) return null
      const who = (email: string) => ({ email, ...(modelsFailed(session.sessionId) ? { modelsFailed: true } : {}) })
      // Only a secret that is confirmed gone means signed out. A store that is slow or does not answer is not: the saved
      // session already says who it is, and the side bar must not offer a sign-in that has just been made.
      const read = readCloudCredential(deps.vault, deps.home).then(
        (credential) => (credential ? who(credential.email) : null),
        (error) => {
          if (error instanceof VaultUnavailable) return who(session.email)
          throw error
        },
      )
      const slow = Promise.withResolvers<ReturnType<typeof who>>()
      const timer = setTimeout(() => slow.resolve(who(session.email)), ACCOUNT_WAIT_MS)
      return Promise.race([read, slow.promise]).finally(() => clearTimeout(timer))
    },
    profile: async () => {
      const session = await profileCredential()
      const device = deviceProfile(deps.home)
      if (!session) return { account: null, profile: device, device: null }
      try {
        return {
          account: accountIdOf(session),
          profile: await cloudProfile(session.url, session.token, deps.send ?? fetch),
          device,
        }
      } catch (error) {
        if (error instanceof ProfileRouteMissing) return null
        throw error
      }
    },
    setProfile: async (account: string | null, revision: string | null, fields: Fields | null) => {
      const session = await profileCredential()
      if (account !== (session ? accountIdOf(session) : null))
        throw new Error("The signed-in account changed. Load your answers again.")
      if (!session) return { account, profile: saveDeviceProfile(deps.home, revision, fields), device: null }
      const body = { app: "openrho", revision }
      let update: Fields | null = null
      if (fields) {
        const { role_other, ...selected } = fields
        update = fields.role === "other" ? { ...selected, role_other: role_other?.trim() || null } : selected
      }
      const profile = await cloudProfile(
        session.url,
        session.token,
        deps.send ?? fetch,
        update ? "PUT" : "DELETE",
        update ? { ...update, ...body } : { revision },
      )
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
    /** The person's own provider keys in the account (one-key.ts); `readable` is false for a cloud without its terms. */
    oneKey: () =>
      signedIn(async (cloud, session, account, email) => {
        const found = await OneKey.read(cloud, session, deps.send)
        return { account, email, readable: !!found, fee: found?.fee ?? null, providers: found?.providers ?? [] }
      }),
    /** Bound to the account the person agreed for: with another one signed in since then, nothing is sent. */
    joinOneKey: (account: string, provider: string, key: string) =>
      signedIn(async (cloud, session, current) => ({
        result:
          account === current
            ? await OneKey.join(cloud, session, provider, key, deps.send)
            : ("other account" as const),
      })),
    leaveOneKey: (account: string, provider: string) =>
      signedIn(async (cloud, session, current) => {
        if (account !== current) return { out: false }
        await OneKey.leave(cloud, session, provider, deps.send)
        return { out: true }
      }),
    credit: () => {
      accountAsked()
      return signedIn((cloud, session) => accountCredit(cloud, session, deps.send))
    },
    /** Where to pay for one thing, signed in as this account. */
    checkout: (order: Order) => signedIn((cloud, session) => startCheckout(cloud, session, order, deps.send)),
    /** What the account holds of one thing, read while a payment is open; a new balance also redraws the meter. */
    owned: (item: BuyItem) => {
      if (item === "credit") accountAsked()
      return signedIn(async (cloud, session) => ({ value: await ownedNow(cloud, session, item, deps.send) }))
    },
    deskrho: () => signedIn((cloud, session) => deskrhoCard(cloud, session, deps.send)),
    openDeskrho: () => signedIn((cloud, session) => deskrhoOpen(cloud, session, deps.send)),
    switchDeskrho: (on: boolean) =>
      signedIn(async (cloud, session) => {
        await deskrhoSwitch(cloud, session, on, deps.send)
        return deskrhoCard(cloud, session, deps.send)
      }),
    /** One choice for all of the account's devices; null while nobody is signed in. */
    thinking: () =>
      signedIn(async (cloud, session) => {
        const thinking = await accountThinking(cloud, session, deps.send)
        return thinking ? { thinking } : {}
      }),
    setThinking: (thinking: Thinking) =>
      signedIn(async (cloud, session) => {
        await changeAccountSettings(cloud, session, { thinking }, deps.send)
        return { thinking }
      }),
    /** A thumb on one of our models, and a note only when the person wrote one and chose to send it. */
    feedback: (input: { model: string; thumb?: "up" | "down" | null; text?: string }) =>
      signedIn(async (cloud, session) => {
        const { text, ...thumb } = input
        await sendModelFeedback(
          { url: cloud, token: session },
          text === undefined ? thumb : { model: input.model, kind: "feedback", text },
          deps.send,
        )
        return { sent: true as const }
      }),
    mcp: () => signedIn((cloud, session) => mcpUsage(cloud, session, deps.send)),
    servers: () => signedIn(async (cloud, session) => ({ servers: await accountServers(cloud, session, deps.send) })),
    /**
     * The account's other computers. This one is left out: the window is already on it and reaches it directly. A
     * cloud that does not answer is an error, never an empty list.
     */
    computers: async () => {
      const credential = await readCloudCredential(deps.vault, deps.home)
      if (!credential) return null
      const self = thisComputer(credential, deps.home)?.toLowerCase()
      const computers = await accountComputers(credential.url, credential.token, deps.send)
      // The cloud names a computer with a UUID; a row it names otherwise would be listed but never reachable.
      return {
        computers: computers.filter((computer) => computer.id.toLowerCase() !== self && computerID(computer.id)),
      }
    },
    /** One request to another computer, answered as it comes; null while signed out. */
    computer: (call: ComputerCall) => signedIn((cloud, session) => computerCall(cloud, session, call, deps.send)),
    /** The latest server order and how far it got; the checkout address is never read. */
    serverOrder: () => signedIn((cloud, session) => accountServerOrder(cloud, session, deps.send)),
    /** Which purse pays for one use at this price and what is left, as the card before a big job reads it; null when unread. */
    toolPurse: async (price?: number) => {
      // The page asks after a press and after credit was bought: what was read a moment ago is no longer what is left.
      GuardPurse.forget()

      const purse = await Effect.runPromise(
        GuardPurse.read({ pieces: true, ...(price === undefined ? {} : { price: { usd: price, known: true } }) }),
      )

      return purse ?? null
    },
    /** Our tools as they stand for this account, or null while nobody is signed in. */
    toolStates: () => signedInAgain((cloud, session) => toolStates(cloud, session, deps.send)),
    /** One press on the Tools page. A sign-in that went away is said out loud, never taken for an empty answer. */
    useTool: async (call: ToolCall) => {
      const answer = await signedIn(async (cloud, session, _account, email) =>
        call.email !== undefined && call.email !== email ? otherAccount : callTool(cloud, session, call, deps.send),
      )

      if (!answer) throw new Error("unauthorized")

      return answer
    },
    /** One paid order of pictures; only a signed-in account can place it. */
    drawPictures: async (order: { readonly prompt: string; readonly operation: string }) => {
      const drawn = await signedIn((cloud, session) => drawPictures(cloud, session, order, deps.send))

      if (!drawn) throw new Error("unauthorized")

      return drawn
    },
    /** The account's shared pages, each with the local file it came from and whether that file changed since. */
    pages: () => signedInAgain((cloud, session, account) => pagesFor(cloud, session, account, deps.home, deps.send)),
    /** Share one .html/.htm page from this computer, or put its new version behind the link it already has. */
    sharePage: (path: string, folder: string) =>
      signedIn((cloud, session, account) => sharePageAt(cloud, session, account, deps.home, path, deps.send, folder)),
    /** Take a page back; only a confirmed answer forgets which file it was. */
    takeBackPage: (id: string) =>
      signedIn((cloud, session, account) => takeBackPageFrom(cloud, session, account, deps.home, id, deps.send)),
    /** The voices of one's own; null while nobody is signed in, which is the panel's sign-in button. */
    voiceClones: () => signedIn((cloud, session) => voiceClones(cloud, session, deps.send)),
    /** Making one, hearing one and deleting one need the account, so a sign-in that went away is said out loud. */
    makeVoiceClone: async (body: NewVoice) => {
      const made = await signedIn((cloud, session) => makeVoiceClone(cloud, session, body, deps.send))

      if (!made) throw new Error("unauthorized")

      return made
    },
    voiceCloneSample: async (id: string) => {
      const sample = await signedIn((cloud, session) => voiceCloneSample(cloud, session, id, deps.send))

      if (!sample) throw new Error("unauthorized")

      return sample
    },
    deleteVoiceClone: async (id: string) => {
      const gone = await signedIn((cloud, session) => deleteVoiceClone(cloud, session, id, deps.send))

      if (!gone) throw new Error("unauthorized")

      return gone
    },
    /** This computer as one of the account's computers: the switch, which computer it is, and whether it is online. */
    remote,
    /** Off closes the relay socket (the running server reads the switch); on connects again as the same computer. */
    setRemote: async (enabled: boolean) => {
      if (!(await readCloudCredential(deps.vault, deps.home))) return null
      await writeRemoteSetting(deps.home, { enabled })
      return remote()
    },
    remoteChat,
    /** Lets one chat in, or ends it (`/remote-control`). Nothing changes while the whole computer is reachable. */
    setRemoteChat: async (sessionID: string, open: boolean) => {
      const credential = await readCloudCredential(deps.vault, deps.home)
      if (!credential) return null
      await letChatIn(deps.home, credential.sessionId, sessionID, open)
      return remoteChat(sessionID)
    },
    /** Whether the way in from before 2.6.0 is gone and the person was not told yet. Also answered signed out. */
    oldWay: async () => ({ gone: oldWayGone(deps.home) }),
    toldOldWay: async () => {
      toldOldWay(deps.home)
      return { gone: false }
    },
    /** Remove this computer from the account and turn remote control off, so it does not register again. */
    removeComputer: async () => {
      const credential = await readCloudCredential(deps.vault, deps.home)
      if (!credential) return null
      await writeRemoteSetting(deps.home, { enabled: false })
      return { removed: await forgetMachine(credential, deps.vault, deps.home, deps.send) }
    },
  }

  /** One chat as the phone reaches it, and the link that opens it there. The link is no key: only the account gets in. */
  async function remoteChat(sessionID: string) {
    // Asked for every chat that opens: who is signed in is enough until one is let in, without the password store.
    const session = readCloudSession(deps.home)
    if (!session) return null
    const setting = readRemoteSetting(deps.home)
    const chats = chatsLetIn(setting, session.sessionId)
    const open = setting.enabled || chats.includes(sessionID)
    const now = open ? await remote() : null
    return {
      open,
      whole: setting.enabled,
      others: chats.filter((id) => id !== sessionID).length,
      online: now?.online ?? null,
      ...(now?.machine ? { link: chatLink(cloudBase(session.url), now.machine.id, sessionID) } : {}),
    }
  }

  async function remote() {
    const credential = await readCloudCredential(deps.vault, deps.home)
    if (!credential) return null
    const setting = readRemoteSetting(deps.home)
    const chats = chatsLetIn(setting, credential.sessionId)
    const machine = readMachine(credential, deps.home)
    let online: boolean | null = null
    // The name as the account knows it: the phone shows the same one.
    let name = machine?.name
    if (machine) {
      try {
        const response = await (deps.send ?? fetch)(
          `${cloudBase(credential.url)}/v1/machines/${encodeURIComponent(machine.id)}`,
          {
            headers: { authorization: `Bearer ${credential.token}` },
            redirect: "error",
            signal: AbortSignal.timeout(15_000),
          },
        )
        const body = response.ok
          ? ((await response.json()) as { machine?: { online?: unknown; name?: unknown } })
          : undefined
        if (typeof body?.machine?.name === "string" && body.machine.name) name = body.machine.name
        online =
          response.status === 404 ? false : typeof body?.machine?.online === "boolean" ? body.machine.online : null
      } catch {
        online = null
      }
    }
    return {
      enabled: setting.enabled,
      removed: setting.removed === true,
      ...(setting.ask ? { ask: setting.ask } : {}),
      ...(chats.length ? { chats } : {}),
      machine: machine ? { id: machine.id, name: name ?? machine.name } : null,
      online,
    }
  }
}

/**
 * Opens a chat of this computer on the phone. `server` is how the phone apps name one of the account's computers: the
 * start of a hash over the user name and address they reach it by (iOS `SessionDirectory.serverKey`, Android the same).
 */
export function chatLink(cloud: string, machineID: string, sessionID: string) {
  const address = `opencode|${cloud}/v1/machines/${machineID}/c`
  return `openrho://session/${sessionID}?server=${createHash("sha256").update(address).digest("hex").slice(0, 12)}`
}

/**
 * Which computer this is, when its record can be read. An unreadable record cannot say, so the list keeps every
 * computer rather than failing: showing this one as another is better than showing none.
 */
function thisComputer(session: Pick<CloudSession, "sessionId" | "url">, home: string) {
  try {
    return readMachine(session, home)?.id
  } catch {
    return undefined
  }
}

export const RhoPanels = makeRhoPanels({ home: rhoHome(), vault: systemVault({ home: rhoHome() }) })
