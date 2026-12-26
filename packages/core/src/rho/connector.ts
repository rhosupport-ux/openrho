export * as RhoConnector from "./connector.js"

import { Integration as IntegrationSchema } from "@openrho/schema/integration"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { Context, Layer } from "effect"
import { systemVault, type CredentialVault } from "./credential-vault.js"
import { cloudBase } from "./device.js"
import { readCloudCredential, readCloudSession, rhoHome } from "./session.js"

/** The integration that holds the RHOBEAR account's sign-in. */
export const ACCOUNT = IntegrationSchema.ID.make("rhobear")

/**
 * Our own connector signs in with the RHOBEAR account this computer already has, so adding it asks for no second
 * sign-in. The account's cloud takes its session as a bearer; the token goes to that cloud's `/mcp` and nowhere else.
 */
export interface Interface {
  /** Whether `url` is the connector of the account signed in here. */
  readonly reaches: (url: string) => boolean
  /** The account's token, read from the system's credential store each time, so a sign-out ends it at once. */
  readonly token: () => Promise<string | undefined>
}

export class Service extends Context.Service<Service, Interface>()("@openrho/RhoConnector") {}

export const make = (input: { readonly home: string; readonly vault: CredentialVault }): Interface => ({
  reaches: (url) => {
    const session = readCloudSession(input.home)
    if (!session || !URL.canParse(url)) return false

    try {
      return new URL(url).href === `${cloudBase(session.url)}/mcp`
    } catch {
      return false
    }
  },
  token: async () => (await readCloudCredential(input.vault, input.home))?.token,
})

export const node = makeGlobalNode({
  service: Service,
  layer: Layer.sync(Service, () => Service.of(make({ home: rhoHome(), vault: systemVault({ home: rhoHome() }) }))),
  deps: [],
})
