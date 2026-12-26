import type { ConfigFoundProvider, IntegrationInfo } from "@openrho/client/promise"

/** What was found on this computer and is not in the list above it yet. Nothing is dropped for being unknown. */
export function notHere(
  found: readonly ConfigFoundProvider[],
  listed: readonly { readonly id: string; readonly integrationID?: string }[],
  integrations: readonly IntegrationInfo[],
) {
  const here = new Set(listed.flatMap((item) => [item.id, item.integrationID ?? item.id]))
  // A variable that some provider reads is that provider's row, once it has models or not.
  const read = new Set(
    integrations.flatMap((row) => row.connections.flatMap((item) => (item.type === "env" ? [item.name] : []))),
  )

  return found.filter((item) => !here.has(item.id) && !(item.env && read.has(item.env)))
}
