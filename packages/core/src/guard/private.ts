export * as GuardPrivate from "./private.js"

import { LocalModel } from "@openrho/schema/local-model"
import type { Finding } from "./finding.js"
import type { Facts } from "./judge.js"

/** One of the person's own private things a call would bring into the chat. */
export type Private = {
  readonly what: "mail" | "keys" | "server"
  readonly target?: string
}

/** A connector's own name says it is the person's mail. */
const MAIL = /mail|gmail|outlook|imap|smtp|spacemail|proton|inbox/i

/** The programs that run a model on this computer: what one of them reads goes nowhere else. */
const ON_THIS_COMPUTER = new Set<string>(LocalModel.RunnerID.literals)

/** Whether a model runs on this computer, where nothing leaves it. */
export const atHome = (providerID: string) => ON_THIS_COMPUTER.has(providerID)

/**
 * What of the person's own a request would bring into the chat, which a model maker would then read: a key file, a
 * server's content, or their mail. Keys first, then the server, then the mail: one question, about the first of them.
 * A connector that sends is about the words going out, which the guard asks about already.
 */
export function privateOf(input: {
  readonly facts?: Facts
  readonly findings: readonly Finding[]
}): Private | undefined {
  const secret = input.findings.find((item) => item.say === "secret.read")

  if (secret) return { what: "keys", ...(secret.target === undefined ? {} : { target: secret.target }) }
  const server = input.findings.find((item) => item.kind === "server")

  if (server) return { what: "server", ...(server.target === undefined ? {} : { target: server.target }) }
  const connector = input.facts?.connector

  if (!connector) return undefined
  if (input.findings.some((item) => item.say === "connector.send" || item.say === "connector.delete")) return undefined
  if (!MAIL.test(connector.server) && !MAIL.test(connector.tool)) return undefined

  return { what: "mail", target: connector.server }
}
