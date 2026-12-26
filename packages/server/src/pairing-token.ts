import { createHmac, timingSafeEqual } from "node:crypto"

/**
 * What a paired phone holds instead of the password. Nothing here is ours but the labels: another program with a
 * password can take this file as it is, keep the `id`s it lets in, and check them on every request.
 */

/** A phone with an access of its own, or one that paired before each had one: those share the time they paired. */
export type Device =
  | { readonly type: "device"; readonly id: string }
  | { readonly type: "older"; readonly paired: number }

const DEVICE_KEY = "opencode-paired-device-v1"

/** `p-<id>.<mac>`. Signed with a key derived from the password, so a new password ends every one. */
export function deviceToken(password: string, id: string) {
  return `p-${id}.${sign(password, id, DEVICE_KEY)}`
}

export function deviceID(password: string, token: string) {
  const match = /^p-([\w-]{22})\.([\w-]+)$/.exec(token)
  if (!match || !same(match[2], sign(password, match[1], DEVICE_KEY))) return undefined
  return match[1]
}

/** The device as text, for a ticket that is signed over it. */
export function format(device: Device) {
  return device.type === "device" ? device.id : `older-${device.paired}`
}

export function parse(text: string): Device | undefined {
  const older = /^older-(\d+)$/.exec(text)
  if (older) return { type: "older", paired: Number(older[1]) }
  return /^[\w-]{22}$/.test(text) ? { type: "device", id: text } : undefined
}

export function sign(password: string, payload: string, label: string) {
  const key = createHmac("sha256", password).update(label).digest()
  return createHmac("sha256", key).update(payload).digest("base64url")
}

export function same(actual: string, expected: string) {
  const [a, b] = [Buffer.from(actual), Buffer.from(expected)]
  return a.length === b.length && timingSafeEqual(a, b)
}
