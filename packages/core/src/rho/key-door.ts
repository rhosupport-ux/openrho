/**
 * The key door: how a phone adds an API key to this computer, or picks which one is used, through a relay that must
 * be able to do neither. The phone never gets a key back.
 *
 * The first time, the phone and the computer swap public keys through the relay, and a relay could hand each of them
 * its own instead. The easy way round it is a QR code: the computer shows its key and a one-time secret, the phone's own
 * scanner reads both off the screen, and each side proves itself with that secret (`scanProof`, `scanAnswer`).
 *
 * Without a camera the person types on the computer the six digits the phone shows. The digits come from both keys
 * and one random value from each side, and the computer is bound to its own (`commit`) before it learns the phone's.
 * Whoever sits in between has to choose its values before it can know the digits: one chance in a million per try.
 * An opening of the door takes one phone and three tries, and only the person at the computer can open it.
 *
 * That tells the computer which phone it is, but not the phone which computer: a relay could say "you are in" itself.
 * So the computer then shows four digits of its own (`answer`), and the phone keeps the computer's key only when the
 * person types those. For wrong digits the computer shows none.
 *
 * From then on the phone seals each request with HPKE to the computer's key, signed by its own (machine/hpke.ts). The
 * same seal proves which phone asks for the other things only a let-in phone may reach from away (`Ask`).
 *
 * Several OpenRho servers can run on one computer, and the one the window talks to need not be the one that holds the
 * relay (remote.ts). So the door's key, the phones let in and an open door live in one owner-only file in the Rho home.
 */
import { KeyDoor } from "@openrho/schema/key-door"
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto"
import { readFileSync, renameSync, statSync, writeFileSync } from "node:fs"
import { mkdir } from "node:fs/promises"
import { join } from "node:path"
import { Flock } from "@openrho/util/flock"
import { Option, Schema } from "effect"
import { openAuth, sealAuth } from "../machine/hpke.js"
import { derivePublicKey, sharedSecret } from "../machine/x25519.js"

const OPEN_MS = 5 * 60_000
const SCAN_MS = 2 * 60_000
const ADDED_MS = 5 * 60_000
const BOX_MS = 5 * 60_000
const TRIES = 3
const INFO = Buffer.from("OpenRho key door v1")
const COMMIT = Buffer.from("OpenRho key door commitment v1")
const DIGITS = Buffer.from("OpenRho key door digits v1")
const ANSWER = Buffer.from("OpenRho key door answer v1")
const SCAN = Buffer.from("OpenRho key door scan v1")
const SCAN_ANSWER = Buffer.from("OpenRho key door scan answer v1")

export const PROVIDERS = ["openai", "google"] as const
export type Provider = (typeof PROVIDERS)[number]
export type Action = "add" | "pick"
/** `text` is the API key to add, or the id of the one to use. */
export type Change = { readonly action: Action; readonly provider: Provider; readonly text: string }
/** Proof that a let-in phone makes one exact request: `text` is what `asked` says of it. */
export type Ask = { readonly action: "ask"; readonly text: string }
export type Request = Change | Ask
export const asked = (method: string, address: string, body: Uint8Array = new Uint8Array()) =>
  `${method} ${address}\n${createHash("sha256").update(body).digest("base64url")}`

/**
 * The one id under which a let-in phone gets a computer's notices: worked out from the key it was let in with, so a
 * phone from away can name no other phone's, and from the computer's, because a phone has one key for all its computers
 * and files each one's notices under this id. In the form the push routes ask for (`Push.DeviceID`).
 */
export const pushID = (phoneKey: string, computerKey: string) =>
  createHash("sha256")
    .update(`OpenRho push id v1\n${phoneKey}\n${computerKey}`)
    .digest("hex")
    .slice(0, 32)
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5")

export interface Keys {
  readonly publicKey: string
  readonly privateKey: Uint8Array
}
export type Reveal = KeyDoor.Reveal
export type Hello = KeyDoor.Hello
/** What the phone seals to: the computer's key, this run of the door, and the computer's clock. */
export type Lock = KeyDoor.Lock
export type Box = KeyDoor.Box

/** The header a let-in phone sends its proof in: the sealed `Ask` as base64url JSON. */
export const ASK_HEADER = "x-openrho-ask"
/** Remote control says with this that a phone signs on for notices from away. The phone's own headers never get here. */
export const FROM_AWAY_HEADER = "x-openrho-from-away"
const decodeBox = Schema.decodeUnknownOption(Schema.fromJsonString(KeyDoor.Box))
export const askFrom = (header: string | null) =>
  header === null ? undefined : Option.getOrUndefined(decodeBox(Buffer.from(header, "base64url").toString("utf8")))

const encode = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url")
/** Exactly 32 bytes in their one base64url spelling, or nothing. */
const decode32 = (text: unknown) => {
  if (typeof text !== "string" || text.length !== 43) return undefined
  const bytes = Buffer.from(text, "base64url")
  return bytes.length === 32 && bytes.toString("base64url") === text ? bytes : undefined
}
const must32 = (text: string) => {
  const bytes = decode32(text)
  if (!bytes) throw new RangeError("Expected 32 bytes in base64url")
  return bytes
}

export const keysFrom = (privateKey: Uint8Array): Keys => ({
  privateKey,
  publicKey: encode(derivePublicKey(privateKey)),
})
export const newKeys = () => keysFrom(new Uint8Array(randomBytes(32)))

/** Binds the computer to its key and random value before it shows the value. */
export const commit = (computerKey: string, computerNonce: string) =>
  createHash("sha256").update(COMMIT).update(must32(computerKey)).update(must32(computerNonce)).digest("base64url")

type Both = Reveal & Omit<Hello, "name">
/** Digits both sides work out. Every part has a fixed length, so no two sets of values read the same. */
const number = (label: Uint8Array, length: number, all: Both) =>
  (
    createHash("sha256")
      .update(label)
      .update(must32(all.computerKey))
      .update(must32(all.computerNonce))
      .update(must32(all.phoneKey))
      .update(must32(all.phoneNonce))
      .digest()
      .readBigUInt64BE(0) %
    10n ** BigInt(length)
  )
    .toString()
    .padStart(length, "0")
/** Shown by the phone, typed on the computer. */
export const digits = (all: Both) => number(DIGITS, 6, all)
/** Shown by the computer once those were right, typed on the phone. */
export const answer = (all: Both) => number(ANSWER, 4, all)

/** What the QR code says. Only from the phone's own scanner: a link somebody sent could name another computer. */
export type Scanned = { readonly computerKey: string; readonly secret: string }
const link = (code: Scanned) => `openrho://door?k=${code.computerKey}&s=${code.secret}`
export const scanned = (text: string): Scanned | undefined => {
  const [, computerKey, secret] = /^openrho:\/\/door\?k=([\w-]{43})&s=([\w-]{43})$/.exec(text) ?? []
  return decode32(computerKey) && decode32(secret) ? { computerKey: computerKey!, secret: secret! } : undefined
}
const mac = (label: Uint8Array, code: Scanned, hello: Omit<Hello, "proof">) =>
  createHmac("sha256", must32(code.secret))
    .update(label)
    .update(must32(code.computerKey))
    .update(must32(hello.phoneKey))
    .update(must32(hello.phoneNonce))
    .update(createHash("sha256").update(hello.name).digest())
    .digest("base64url")
/** The phone read this computer's screen. */
export const scanProof = (code: Scanned, hello: Omit<Hello, "proof">) => mac(SCAN, code, hello)
/** And this is the computer whose screen it read, which has let it in. */
export const scanAnswer = (code: Scanned, hello: Omit<Hello, "proof">) => mac(SCAN_ANSWER, code, hello)

const bound = (box: Omit<Box, "enc" | "data">) =>
  Buffer.from([box.door, box.at, box.action, box.provider, box.phoneKey].join("\n"))

/** The phone's half, here for the tests: what the iPhone does with CryptoKit. */
export const seal = (phone: Keys, lock: Lock, request: Request): Box => {
  const box: Omit<Box, "enc" | "data"> = {
    phoneKey: phone.publicKey,
    door: lock.door,
    at: lock.at,
    action: request.action,
    provider: request.action === "ask" ? "" : request.provider,
  }
  const sealed = sealAuth(phone.privateKey, must32(lock.computerKey), new Uint8Array(randomBytes(32)), {
    info: INFO,
    aad: bound(box),
    plaintext: Buffer.from(request.text),
  })
  if (!sealed) throw new RangeError("The computer's key can't be used")
  return { ...box, enc: encode(sealed.enc), data: encode(sealed.ciphertext) }
}

// Its last use is written at most this often.
const USED_EVERY = 60_000
const FILE = "key-door.json"
const Saved = Schema.Struct({
  key: Schema.String,
  phones: Schema.Array(
    Schema.Struct({
      key: Schema.String,
      name: Schema.String,
      added: Schema.Number,
      arrived: Schema.optional(Schema.Boolean),
      used: Schema.optional(Schema.Number),
    }),
  ),
  opening: Schema.optional(
    Schema.Struct({
      until: Schema.Number,
      nonce: Schema.String,
      scan: Schema.Struct({ secret: Schema.String, until: Schema.Number }),
      tries: Schema.Number,
      hello: Schema.optional(
        Schema.Struct({ phoneKey: Schema.String, phoneNonce: Schema.String, name: Schema.String }),
      ),
    }),
  ),
})
type Saved = typeof Saved.Type
export type Phone = Saved["phones"][number]
const decodeSaved = Schema.decodeUnknownOption(Schema.fromJsonString(Saved))

/** What is saved, or nothing when there is no file, it can't be read, or another user could have read it. */
function read(home: string): Saved | undefined {
  const file = join(home, FILE)
  try {
    if (process.platform !== "win32" && (statSync(file).mode & 0o077) !== 0) return undefined
    const saved = Option.getOrUndefined(decodeSaved(readFileSync(file, "utf8")))
    return saved && decode32(saved.key) ? saved : undefined
  } catch {
    return undefined
  }
}

export interface DoorOptions {
  /** The Rho home (session.ts), shared by every OpenRho server on this computer. */
  readonly home: string
  readonly now?: () => number
}

/** What typing the digits came to. */
export type Typed =
  | { readonly result: "allowed"; readonly name: string; readonly answer: string }
  | { readonly result: "wrong"; readonly left: number }
  | { readonly result: "over" }

export type Door = ReturnType<typeof makeDoor>

const doors = new Map<string, Door>()
/** This server's one door for a Rho home: the relay (remote.ts) and the API must know the same spent requests. */
export const doorOf = (home: string) => {
  const known = doors.get(home) ?? makeDoor({ home })
  doors.set(home, known)
  return known
}

export function makeDoor(options: DoorOptions) {
  const now = options.now ?? Date.now
  // New for every run of OpenRho, so a box from before a restart, when `seen` was lost, no longer fits.
  const door = encode(randomBytes(32))
  const seen = new Map<string, number>()

  const load = (): Saved | undefined => {
    const saved = read(options.home)
    return saved?.opening && now() > saved.opening.until ? { ...saved, opening: undefined } : saved
  }

  /** Reads, changes and writes in one step, whichever servers do so at the same time. */
  const change = async <T>(step: (saved: Saved | undefined) => readonly [Saved | undefined, T]): Promise<T> => {
    await mkdir(options.home, { recursive: true })
    return Flock.withLock(
      "rho-key-door",
      async () => {
        const [next, answer] = step(load())
        if (next) {
          const file = join(options.home, FILE)
          const temporary = `${file}.${process.pid}.tmp`
          writeFileSync(temporary, `${JSON.stringify(next)}\n`, { mode: 0o600 })
          renameSync(temporary, file)
        }
        return answer
      },
      { dir: join(options.home, ".locks"), timeoutMs: 15_000 },
    )
  }

  /** The door closes behind the phone that came in. */
  const letIn = (saved: Saved, key: string, name: string): Saved => ({
    ...saved,
    opening: undefined,
    phones: [...saved.phones.filter((phone) => phone.key !== key), { key, name, added: now() }],
  })

  return {
    /** The person asked, on the computer, to add a phone. */
    open: () =>
      change((saved) => {
        const kept = saved ?? { key: encode(newKeys().privateKey), phones: [] }
        const scan = { secret: encode(randomBytes(32)), until: now() + SCAN_MS }
        const opening = { until: now() + OPEN_MS, nonce: encode(randomBytes(32)), scan, tries: 0 }
        return [{ ...kept, opening }, undefined]
      }),
    close: () => change((saved) => [saved && { ...saved, opening: undefined }, undefined]),
    /** What the window shows: whether it is open, until when, and the phone that waits for its digits. */
    state(): KeyDoor.State {
      const saved = load()
      const opening = saved?.opening
      const phones = (saved?.phones ?? []).map((phone) => ({ id: phone.key, name: phone.name, added: phone.added }))
      if (!saved || !opening) {
        const added = saved?.phones.findLast((phone) => Math.abs(now() - phone.added) < ADDED_MS)
        return added
          ? { open: false, added: added.name, done: added.arrived === true, phones }
          : { open: false, phones }
      }
      const computerKey = keysFrom(must32(saved.key)).publicKey
      return {
        open: true,
        phones,
        until: opening.until,
        left: TRIES - opening.tries,
        phone: opening.hello?.name,
        link: now() > opening.scan.until ? undefined : link({ computerKey, secret: opening.scan.secret }),
      }
    },
    phones: (): readonly Phone[] => load()?.phones ?? [],
    /** Under which id a phone gets this computer's notices; none while the door has no key yet. */
    pushID(phoneKey: string) {
      const saved = load()
      return saved && pushID(phoneKey, keysFrom(must32(saved.key)).publicKey)
    },
    /** The phone made a sealed request (`unseal`), so it knows this computer: the first meeting is over. */
    arrived: async (phoneKey: string) => {
      const at = now()
      const news = (phone: Phone) => phone.key === phoneKey && (!phone.arrived || at - (phone.used ?? 0) >= USED_EVERY)
      if (!load()?.phones.some(news)) return
      await change((saved) => [
        saved && {
          ...saved,
          phones: saved.phones.map((phone) => (phone.key === phoneKey ? { ...phone, arrived: true, used: at } : phone)),
        },
        undefined,
      ])
    },
    /** Its next request is refused, also one it sealed before. */
    remove: (phoneKey: string) =>
      change((saved) => [
        saved && { ...saved, phones: saved.phones.filter((phone) => phone.key !== phoneKey) },
        undefined,
      ]),
    /** Every phone is out, and the door has a new key. */
    reset: () => change(() => [{ key: encode(newKeys().privateKey), phones: [] }, undefined]),

    /** First step, from the phone. The answer says nothing about the digits. */
    start(): { commitment: string } | undefined {
      const saved = load()
      if (!saved?.opening || saved.opening.hello) return undefined
      return { commitment: commit(keysFrom(must32(saved.key)).publicKey, saved.opening.nonce) }
    },

    /** Second step: the phone's key and random value, once per opening, and only then the computer's. */
    offer: (hello: Hello) =>
      change<Reveal | undefined>((saved) => {
        if (!saved?.opening || (saved.opening.hello && hello.proof === undefined)) return [undefined, undefined]
        const keys = keysFrom(must32(saved.key))
        const phoneKey = decode32(hello.phoneKey)
        if (!phoneKey || !decode32(hello.phoneNonce) || !sharedSecret(keys.privateKey, phoneKey))
          return [undefined, undefined]
        const name = hello.name.replace(/\p{C}/gu, "").trim().slice(0, 100) || "Phone"
        const reveal = { computerKey: keys.publicKey, computerNonce: saved.opening.nonce }
        if (hello.proof !== undefined) {
          const { secret, until } = saved.opening.scan
          const code = { computerKey: keys.publicKey, secret }
          const proof = decode32(hello.proof)
          if (now() > until || !proof || !timingSafeEqual(proof, must32(scanProof(code, hello))))
            return [undefined, undefined]
          return [letIn(saved, hello.phoneKey, name), { ...reveal, proof: scanAnswer(code, hello) }]
        }
        const opening = { ...saved.opening, hello: { phoneKey: hello.phoneKey, phoneNonce: hello.phoneNonce, name } }
        return [{ ...saved, opening }, reveal]
      }),

    /** The digits the person typed on the computer. "over": the door has to be opened again. */
    type: (typed: string) =>
      change<Typed>((saved) => {
        const opening = saved?.opening
        if (!saved || !opening?.hello) return [undefined, { result: "over" }]
        const { phoneKey, phoneNonce, name } = opening.hello
        const computerKey = keysFrom(must32(saved.key)).publicKey
        const both = { computerKey, computerNonce: opening.nonce, phoneKey, phoneNonce }
        const expected = digits(both)
        if (/^\d{6}$/.test(typed) && timingSafeEqual(Buffer.from(typed), Buffer.from(expected))) {
          return [letIn(saved, phoneKey, name), { result: "allowed", name, answer: answer(both) }]
        }
        const tries = opening.tries + 1
        if (tries < TRIES)
          return [
            { ...saved, opening: { ...opening, tries } },
            { result: "wrong", left: TRIES - tries },
          ]
        return [{ ...saved, opening: undefined }, { result: "over" }]
      }),

    /** Nothing until a phone was let in: before that there is nothing to seal to. */
    lock(): Lock | undefined {
      const saved = load()
      if (!saved?.phones.length) return undefined
      return { computerKey: keysFrom(must32(saved.key)).publicKey, door, at: now() }
    },

    /** Opens a sealed request of a phone on the list, once, within five minutes. */
    unseal(box: Box): (Request & { readonly phone: string }) | undefined {
      const saved = load()
      const phoneKey = decode32(box.phoneKey)
      const enc = decode32(box.enc)
      if (!saved || !phoneKey || !enc || typeof box.data !== "string" || box.door !== door) return undefined
      if (!Number.isSafeInteger(box.at) || Math.abs(now() - box.at) > BOX_MS || seen.has(box.enc)) return undefined
      const phone = saved.phones.find((phone) => phone.key === box.phoneKey)?.name
      if (phone === undefined) return undefined
      const provider = PROVIDERS.find((known) => known === box.provider)
      const opened = openAuth(must32(saved.key), phoneKey, {
        enc,
        ciphertext: Buffer.from(box.data, "base64url"),
        info: INFO,
        aad: bound(box),
      })
      const text = opened && Buffer.from(opened).toString("utf8")
      if (!text) return undefined
      for (const [used, at] of seen) if (now() - at > BOX_MS) seen.delete(used)
      seen.set(box.enc, box.at)
      if (box.action === "ask" && box.provider === "") return { action: "ask", text, phone }
      if (provider && (box.action === "add" || box.action === "pick"))
        return { action: box.action, provider, text, phone }
      return undefined
    },
  }
}
