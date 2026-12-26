export * as ServerAuth from "./auth"

import { Context, Layer, Option, Redacted } from "effect"
import { createHash, timingSafeEqual } from "node:crypto"
import { deviceID, format, deviceToken, parse, same, sign, type Device } from "./pairing-token"

export type { Device }

export type DecodedCredentials = {
  readonly username: string
  readonly password: Redacted.Redacted
}

export type Info = {
  readonly password: Option.Option<string>
  readonly username: string
}

// RFC 6265bis caps browser cookie Max-Age at 400 days.
export const SESSION_COOKIE_SECONDS = 400 * 24 * 60 * 60
export const FILE_TICKET_TTL_SECONDS = 60 * 60

export class Config extends Context.Service<Config, Info>()("@openrho/ServerAuthConfig") {
  static configLayer(input: Pick<Info, "password">) {
    return Layer.succeed(this, this.of({ ...input, username: "opencode" }))
  }

  static get layer() {
    return this.configLayer({ password: Option.none() })
  }
}

function passwordOf(config: Info) {
  if (Option.isNone(config.password) || config.password.value === "") return undefined
  return config.password.value
}

/** Whether two secrets match, compared as hashes so neither the time taken nor their lengths say anything. */
export function equalSecret(actual: string, expected: string) {
  return timingSafeEqual(createHash("sha256").update(actual).digest(), createHash("sha256").update(expected).digest())
}

export function required(config: Info) {
  return passwordOf(config) !== undefined
}

// Session tokens issued by pairing links are accepted anywhere the password is, while their phone is on the list
// (paired-devices.ts), which is asked once per request.
export function authorized(credentials: DecodedCredentials, config: Info) {
  const expected = passwordOf(config)
  if (expected === undefined || credentials.username !== config.username) return false
  const password = Redacted.value(credentials.password)
  return equalSecret(password, expected) || verifySession(password, config)
}

/** A new phone's token. Rotating the password revokes every one. */
export function issueDevice(config: Info, id: string) {
  const password = passwordOf(config)
  return password === undefined ? undefined : deviceToken(password, id)
}

/** Which password a phone paired with, for servers with different ones that share a database. */
export function passwordFingerprint(config: Info) {
  const password = passwordOf(config)
  return password === undefined ? undefined : sign(password, "", "opencode-password-fingerprint-v1")
}

// `<seconds>.<mac>`, the session every phone got before each had an access of its own: a future timestamp, so the time
// it paired is known. Those phones keep theirs until they are removed together.
export function issueSession(config: Info, now = Date.now()) {
  const password = passwordOf(config)
  if (password === undefined) return
  const stamp = String(Math.floor(now / 1000) + SESSION_COOKIE_SECONDS)
  return `${stamp}.${sign(password, stamp, SESSION_KEY)}`
}

export function verifySession(token: string, config: Info) {
  return sessionDevice(token, config) !== undefined
}

/** The phone or browser a session token belongs to, if this server signed it. */
export function sessionDevice(token: string, config: Info): Device | undefined {
  const password = passwordOf(config)
  if (password === undefined) return undefined
  const id = deviceID(password, token)
  if (id !== undefined) return { type: "device", id }
  const stamp = verifySignature(token, (timestamp) => sign(password, timestamp, SESSION_KEY))
  return stamp === undefined ? undefined : { type: "older", paired: (stamp - SESSION_COOKIE_SECONDS) * 1000 }
}

// File tickets stand in for credentials on media URLs, which cannot carry a header. Each is signed with its own key
// over its expiry and the exact machine path, so it reads that one file, can't pass as a session or the reverse, and
// is revoked with the password like a session. It names who asked for it, so a paired phone's ends with the phone.
// `expires` is in milliseconds, as the API reports times.
export function issueFileTicket(config: Info, path: string, now = Date.now(), device?: Device) {
  const password = passwordOf(config)
  if (password === undefined) return
  const expires = String(Math.floor(now / 1000) + FILE_TICKET_TTL_SECONDS)
  const owner = device ? format(device) : COMPUTER
  return {
    ticket: `${expires}.${sign(password, `${expires}\n${path}\n${owner}`, OWNED_FILE_TICKET_KEY)}.${owner}`,
    expires: Number(expires) * 1000,
  }
}

export function verifyFileTicket(ticket: string, path: string, config: Info, now = Date.now()) {
  const password = passwordOf(config)
  if (password === undefined) return false
  const [stamp, mac, owner, ...rest] = ticket.split(".")
  // Only names this server gives: the signature separates its parts with a line break, which a path may hold too.
  if (rest.length > 0 || (owner !== undefined && owner !== COMPUTER && parse(owner) === undefined)) return false
  const expires = verifySignature(`${stamp}.${mac}`, (timestamp) =>
    owner === undefined
      ? sign(password, `${timestamp}\n${path}`, FILE_TICKET_KEY)
      : sign(password, `${timestamp}\n${path}\n${owner}`, OWNED_FILE_TICKET_KEY),
  )
  return expires !== undefined && expires * 1000 > now
}

/**
 * The phone a file ticket that `verifyFileTicket` accepted was issued to; undefined for the computer itself. A ticket
 * from before tickets named anyone may be an older phone's, so it goes with those.
 */
export function fileTicketDevice(ticket: string): Device | undefined {
  const [expires, , owner] = ticket.split(".")
  if (owner === undefined) return { type: "older", paired: (Number(expires) - FILE_TICKET_TTL_SECONDS) * 1000 }
  return parse(owner)
}

function verifySignature(token: string, mac: (timestamp: string) => string) {
  const parts = token.split(".")
  if (parts.length !== 2 || !/^\d+$/.test(parts[0])) return undefined
  const timestamp = Number(parts[0])
  if (!Number.isSafeInteger(timestamp)) return undefined
  return same(parts[1], mac(parts[0])) ? timestamp : undefined
}

// Browsers share cookies across ports on the same host, so the name carries the port to keep local servers apart.
export function sessionCookieName(host: string | undefined) {
  const port = URL.parse(`http://${host ?? ""}`)?.port
  return port ? `opencode_session_${port}` : "opencode_session"
}

const SESSION_KEY = "opencode-session-v1"
// Tickets that name nobody, which versions before this one issued.
const FILE_TICKET_KEY = "opencode-machine-file-v1"
const OWNED_FILE_TICKET_KEY = "opencode-machine-file-v2"
const COMPUTER = "computer"
