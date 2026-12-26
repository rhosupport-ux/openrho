import type { ConnectionInfo, IntegrationInfo } from "@openrho/client/promise"

export type ProviderAccount = Extract<ConnectionInfo, { type: "credential" }>

export function providerAccounts(integration: IntegrationInfo | undefined) {
  return (
    integration?.connections.filter((connection): connection is ProviderAccount => connection.type === "credential") ??
    []
  )
}

export function activeProviderAccount(integration: IntegrationInfo | undefined) {
  return providerAccounts(integration)[0]
}

/** Its chats run on a key, pasted or in the environment, and not on a sign-in; wherever else its settings stand. */
export function runsOnKey(integration: IntegrationInfo | undefined) {
  const account = activeProviderAccount(integration)

  return account
    ? account.method === "key"
    : (integration?.connections.some((connection) => connection.type === "env") ?? false)
}

/** The sign-in of an identity among the accounts, if any: an identity has only that one. */
export function identityAccount(accounts: readonly ProviderAccount[]) {
  return accounts.find((account) => account.experimental?.identity)
}
