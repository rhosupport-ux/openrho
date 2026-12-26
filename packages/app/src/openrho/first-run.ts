import type { IntegrationInfo } from "@openrho/client/promise"

/**
 * The connections that can bring a model. An app connected in the first minute (Gmail, GitHub) is an integration too,
 * but nothing to chat with.
 */
export const modelConnections = (integrations: readonly IntegrationInfo[]) =>
  integrations.filter((row) => !["mcp", "websearch"].includes(row.metadata?.source) && row.connections.some(works))

/** A connection whose sign-in is missing or over brings nothing until the person signs in again. */
const works = (item: IntegrationInfo["connections"][number]) => !("status" in item && item.status)

/** What the new chat screen shows on a fresh install: wait for the catalogs, ask for the RHOBEAR sign-in, or chat. */
export function firstRun(anyConnection: boolean | undefined, looking = false) {
  if (looking) return "look" as const

  if (anyConnection === undefined) return "wait" as const

  if (anyConnection) return "chat" as const

  return "sign-in" as const
}

/**
 * How the sign-in screen opens OpenRho's connect dialog: at one provider alone (Sign in with RHOBEAR), or at the
 * whole list (Use another provider); at the server's default location when the new chat has no folder yet.
 */
export function signInDialog(provider: string | undefined, directory: string | undefined) {
  return { provider, standalone: provider !== undefined, defaultLocation: directory === undefined }
}
