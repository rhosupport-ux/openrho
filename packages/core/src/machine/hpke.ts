/**
 * HPKE (RFC 9180), the one way OpenRho uses it: a single message in Auth mode with DHKEM(X25519, HKDF-SHA256),
 * HKDF-SHA256 and AES-128-GCM. Only the holder of `recipient` can open it, and it opens only when it was sealed with
 * the private half of `sender`. Apple's CryptoKit has the same suite built in, which is what the iPhone seals with.
 */
import { createCipheriv, createDecipheriv, createHmac } from "node:crypto"
import { derivePublicKey, sharedSecret } from "./x25519.js"

const VERSION = Buffer.from("HPKE-v1")
const KEM = Buffer.concat([Buffer.from("KEM"), Buffer.from([0x00, 0x20])])
const SUITE = Buffer.concat([Buffer.from("HPKE"), Buffer.from([0x00, 0x20, 0x00, 0x01, 0x00, 0x01])])
const MODE_AUTH = Buffer.from([0x02])
const EMPTY = Buffer.alloc(0)
const TAG_BYTES = 16

const hmac = (key: Uint8Array, data: Uint8Array) => createHmac("sha256", key).update(data).digest()

const extract = (suite: Uint8Array, salt: Uint8Array, label: string, input: Uint8Array) =>
  // An empty salt and one of 32 zero bytes are the same HMAC key.
  hmac(salt.length ? salt : Buffer.alloc(32), Buffer.concat([VERSION, suite, Buffer.from(label), input]))

/** One HKDF block, 32 bytes, is the most this suite asks for. */
const expand = (suite: Uint8Array, key: Uint8Array, label: string, info: Uint8Array, length: 12 | 16 | 32) =>
  hmac(
    key,
    Buffer.concat([Buffer.from([0, length]), VERSION, suite, Buffer.from(label), info, Buffer.from([1])]),
  ).subarray(0, length)

const schedule = (dh: Uint8Array, enc: Uint8Array, recipient: Uint8Array, sender: Uint8Array, info: Uint8Array) => {
  const shared = expand(
    KEM,
    extract(KEM, EMPTY, "eae_prk", dh),
    "shared_secret",
    Buffer.concat([enc, recipient, sender]),
    32,
  )
  const context = Buffer.concat([
    MODE_AUTH,
    extract(SUITE, EMPTY, "psk_id_hash", EMPTY),
    extract(SUITE, EMPTY, "info_hash", info),
  ])
  const secret = extract(SUITE, shared, "secret", EMPTY)
  return { key: expand(SUITE, secret, "key", context, 16), nonce: expand(SUITE, secret, "base_nonce", context, 12) }
}

export interface Sealed {
  /** The one-time public key this message was sealed with. */
  readonly enc: Uint8Array
  readonly ciphertext: Uint8Array
}

/** Opens a message sealed to `recipient` (a private key) by `sender` (a public key), or nothing. Never throws. */
export const openAuth = (
  recipient: Uint8Array,
  sender: Uint8Array,
  message: Sealed & { readonly info: Uint8Array; readonly aad: Uint8Array },
): Uint8Array | undefined => {
  if (message.enc.length !== 32 || sender.length !== 32 || message.ciphertext.length < TAG_BYTES) return undefined
  // A key of small order gives no shared secret here (the runtime refuses it), as RFC 9180 section 7.1.4 asks.
  const once = sharedSecret(recipient, message.enc)
  const known = sharedSecret(recipient, sender)
  if (!once || !known) return undefined
  const { key, nonce } = schedule(
    Buffer.concat([once, known]),
    message.enc,
    derivePublicKey(recipient),
    sender,
    message.info,
  )
  const split = message.ciphertext.length - TAG_BYTES
  const cipher = createDecipheriv("aes-128-gcm", key, nonce, { authTagLength: TAG_BYTES })
  cipher.setAAD(message.aad)
  cipher.setAuthTag(message.ciphertext.subarray(split))
  try {
    return new Uint8Array(Buffer.concat([cipher.update(message.ciphertext.subarray(0, split)), cipher.final()]))
  } catch {
    return undefined
  }
}

/** The sender's half. `once` is a fresh private key for this one message: using it twice breaks the seal. */
export const sealAuth = (
  sender: Uint8Array,
  recipient: Uint8Array,
  once: Uint8Array,
  message: { readonly info: Uint8Array; readonly aad: Uint8Array; readonly plaintext: Uint8Array },
): Sealed | undefined => {
  const first = sharedSecret(once, recipient)
  const second = sharedSecret(sender, recipient)
  if (!first || !second) return undefined
  const enc = derivePublicKey(once)
  const { key, nonce } = schedule(Buffer.concat([first, second]), enc, recipient, derivePublicKey(sender), message.info)
  const cipher = createCipheriv("aes-128-gcm", key, nonce, { authTagLength: TAG_BYTES })
  cipher.setAAD(message.aad)
  const body = Buffer.concat([cipher.update(message.plaintext), cipher.final()])
  return { enc, ciphertext: new Uint8Array(Buffer.concat([body, cipher.getAuthTag()])) }
}
