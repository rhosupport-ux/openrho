import { VaultUnavailable } from "./credential-vault"

// The sign-ins whose last read of their models failed, by session: a new sign-in starts with a clean slate, and a late
// answer to an old one changes nothing for it.
const failed = new Set<unknown>()

/** This sign-in's models are here. */
export function modelsArrived(sessionId: unknown) {
  failed.delete(sessionId)
}

/**
 * This sign-in's models could not be read. A credential store that did not answer does not count: that is a slow
 * computer, which signing in again does not help, and the next read may well get through.
 */
export function modelsRefused(sessionId: unknown, error: unknown) {
  if (error instanceof VaultUnavailable) return
  failed.add(sessionId)
}

/** Whether this sign-in's models could not be read when they were last asked for. */
export const modelsFailed = (sessionId: string) => failed.has(sessionId)
