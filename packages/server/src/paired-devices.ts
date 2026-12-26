export * as PairedDevices from "./paired-devices"

import { Database } from "@openrho/core/database/database"
import { KV } from "@openrho/core/kv"
import { PushList } from "@openrho/core/push/list"
import { doorOf } from "@openrho/core/rho/key-door"
import { rhoHome } from "@openrho/core/rho/session"
import { SessionTable } from "@openrho/core/session/sql"
import { MACHINE_FILE_TICKET_QUERY } from "@openrho/protocol/groups/machine"
import { PTY_CONNECT_TICKET_QUERY } from "@openrho/protocol/groups/pty"
import {
  PAIRING_CONNECT_PATH,
  PAIRING_MODEL_HEADER,
  PAIRED_OLDER_ID,
  type PairedDevices as Listed,
} from "@openrho/protocol/groups/server"
import { TerminalsOffError } from "@openrho/protocol/errors"
import { Push } from "@openrho/schema/push"
import { makeGlobalNode } from "@openrho/util/effect/app-node"
import { Clock, Context, Effect, Layer, Option, Schema, Stream } from "effect"
import { HttpBody, HttpRouter, HttpServerRequest, HttpServerResponse } from "effect/http"
import { randomBytes } from "node:crypto"
import { ServerAuth } from "./auth"
import { pairedRequest, queryParam, unauthorizedResponse } from "./middleware/authorization"

const Stored = Schema.Struct({
  name: Schema.String,
  paired: Schema.Number,
  // The password the token was signed with, as a fingerprint: servers with other passwords share this database.
  signer: Schema.String,
  model: Schema.optional(Schema.String),
})
const decodeStored = Schema.decodeUnknownOption(Stored)

const deviceKey = (id: string) => `pairing:device:${id}`
const usedKey = (id: string) => `pairing:used:${id}`
/**
 * Marks an id as one the key door gave a phone. Written before the phone's sign-on, and kept when its notices end: the id
 * is that phone's for good, and a sign-on already under way may still be written. The next start clears it.
 */
const pushDoorPrefix = PushList.doorKey("")
// A phone let in by its six digits (core/rho/key-door.ts), which every server on this computer shares.
export const doorPrefix = "door:"
// For each password, as its phones are its own: when "Remove all older phones" was pressed. From then on every older
// access is refused, whatever date it carries: this server gives out none, and a wrong clock could have dated one ahead.
// Before that it refuses none: OLDER_EXPECTED says there may be some, and OLDER_NONE, for a new database or a new
// password, that there are none to show until one comes.
const olderPrefix = "pairing:older:"
const OLDER_EXPECTED = -1
const OLDER_NONE = 0

// Asked again this often while a phone has something open, so a removal made by another server process counts as well.
const RECHECK = "500 millis"
const USED_EVERY = 60_000
// Its last use is written once a minute, so a device with something open is never older than this.
const HERE_FOR = 90_000
const LENT_FOR = 2 * 60_000

export interface Interface {
  /** Adds a phone and returns its token, which is not stored. */
  readonly add: (name: string) => Effect.Effect<string | undefined>
  readonly list: () => Effect.Effect<Listed>
  /** Its access, its open connections and its notifications end. */
  readonly remove: (id: string) => Effect.Effect<void>
  readonly removeOlder: () => Effect.Effect<void>
  readonly allowed: (device: ServerAuth.Device) => Effect.Effect<boolean>
  /** `model`: what kind of device its request says it is. */
  readonly used: (device: ServerAuth.Device, model?: string) => Effect.Effect<void>
  /** Whether this phone may use the computer's terminals: yes, until its switch is turned off. */
  readonly terminals: (device: ServerAuth.Device) => Effect.Effect<boolean>
  readonly setTerminals: (id: string, on: boolean) => Effect.Effect<void>
  readonly nameOf: (device: ServerAuth.Device) => Effect.Effect<string>
  /** Before a phone signs on for notifications: marks its id when the key door gave it. `away`: remote control says so. */
  readonly signsOn: (id: Push.DeviceID, away: boolean) => Effect.Effect<void>
  /** Ties a phone's notifications to the access that registered them, and takes the phone's name from there. */
  readonly notifies: (id: Push.DeviceID, name: string) => Effect.Effect<void>
  /** Ends a phone's notifications and forgets whose they were. */
  readonly silence: (id: Push.DeviceID) => Effect.Effect<void>
  /** Remembers which phone a one-use connection ticket was issued to. */
  readonly lend: (ticket: string) => Effect.Effect<void>
  readonly borrower: (ticket: string) => ServerAuth.Device | undefined
}

export class Service extends Context.Service<Service, Interface>()("@openrho/PairedDevices") {}

/** The paired phone or browser this request comes from; absent for the computer itself, which uses the password. */
export const Current = Context.Reference<ServerAuth.Device | undefined>("@openrho/PairedDevices/Current", {
  defaultValue: () => undefined,
})

/** The Rho home whose key door this server serves; tests give their own. */
export const Home = Context.Reference<string>("@openrho/PairedDevices/Home", { defaultValue: () => rhoHome() })

const make = (password: Option.Option<string>) => {
  const auth: ServerAuth.Info = { password, username: "opencode" }
  return Layer.effect(
    Service,
    Effect.gen(function* () {
      const kv = yield* KV.Service
      const db = (yield* Database.Service).db
      const push = yield* PushList.Service
      const door = doorOf(yield* Home)
      const signer = ServerAuth.passwordFingerprint(auth)
      const olderKey = olderPrefix + (signer ?? "")
      const older = `older:${signer ?? ""}`
      const lent = new Map<string, { readonly device: ServerAuth.Device; readonly until: number }>()

      if (signer !== undefined) {
        const unused =
          (yield* kv.scan({ prefix: "", limit: 1 })).entries.length === 0 &&
          (yield* db.select({ id: SessionTable.id }).from(SessionTable).limit(1).get().pipe(Effect.orDie)) === undefined
        const newPassword = (yield* kv.scan({ prefix: olderPrefix, limit: 1 })).entries.length > 0
        // Only where there is no mark yet, in one step: a removal another server makes meanwhile stays.
        yield* KV.create(db, olderKey, unused || newPassword ? OLDER_NONE : OLDER_EXPECTED)
      }

      const stored = Effect.fnUntraced(function* (id: string) {
        return Option.filter(decodeStored(yield* kv.get(deviceKey(id))), (entry) => entry.signer === signer)
      })
      const lastUsed = Effect.fnUntraced(function* (id: string) {
        const value = yield* kv.get(usedKey(id))
        return typeof value === "number" ? value : undefined
      })
      const usedID = (device: ServerAuth.Device) => (device.type === "older" ? older : device.id)
      // The phones that get notifications, with the access each registered with: unknown for one that has not come back
      // since this list exists.
      const notified = Effect.fnUntraced(function* () {
        return yield* Effect.forEach((yield* push.info()).devices, (device) =>
          kv.get(PushList.ownerKey(device.id)).pipe(Effect.map((owner) => ({ id: device.id, owner }))),
        )
      })
      const silence = Effect.fnUntraced(function* (id: Push.DeviceID) {
        yield* push.remove(id)
        yield* kv.remove(PushList.ownerKey(id))
      })

      // Whether a phone that is let in now gets its notices under this id.
      const fromDoor = (id: Push.DeviceID) => door.phones().some((phone) => door.pushID(phone.key) === id)
      // A new password puts the let-in phones out and gives the door a new key while no server runs: their notices end
      // here. By the id alone, not by who signed on: another server on this database can have a password of its own.
      yield* Effect.forEach(yield* KV.scanAll(kv, pushDoorPrefix, 1000), (entry) => {
        const id = Push.DeviceID.make(entry.key.slice(pushDoorPrefix.length))
        return fromDoor(id) ? Effect.void : silence(id).pipe(Effect.andThen(kv.remove(entry.key)))
      })

      const allowed = Effect.fn("PairedDevices.allowed")(function* (device: ServerAuth.Device) {
        if (device.type === "device") return Option.isSome(yield* stored(device.id))
        const removed = yield* kv.get(olderKey)
        return typeof removed !== "number" || removed <= OLDER_NONE
      })

      return Service.of({
        silence,
        signsOn: Effect.fn("PairedDevices.signsOn")(function* (id, away) {
          if (away || fromDoor(id)) yield* kv.set(pushDoorPrefix + id, true)
        }),
        add: Effect.fn("PairedDevices.add")(function* (name) {
          const id = randomBytes(16).toString("base64url")
          const token = ServerAuth.issueDevice(auth, id)
          if (token === undefined || signer === undefined) return
          const now = yield* Clock.currentTimeMillis
          yield* kv.set(deviceKey(id), { name, paired: now, signer })
          return token
        }),
        list: Effect.fn("PairedDevices.list")(function* () {
          const entries = yield* KV.scanAll(kv, deviceKey(""), 1000)
          const off = new Set(
            (yield* KV.scanAll(kv, PushList.terminalsOffKey(""), 1000)).map((entry) =>
              entry.key.slice(PushList.terminalsOffKey("").length),
            ),
          )
          const now = yield* Clock.currentTimeMillis
          const here = (used: number | undefined) => used !== undefined && now - used < HERE_FOR
          const devices = yield* Effect.forEach(entries, (entry) => {
            const value = Option.getOrUndefined(decodeStored(entry.value))
            if (value === undefined || value.signer !== signer) return Effect.succeed([])
            const id = entry.key.slice(deviceKey("").length)
            return lastUsed(id).pipe(
              Effect.map((used) => [
                {
                  id,
                  name: value.name,
                  ...(value.model ? { model: value.model } : {}),
                  here: here(used),
                  terminals: !off.has(id),
                  time: { paired: value.paired, ...seen(used) },
                },
              ]),
            )
          })
          const letIn = door.phones().map((phone) => ({
            id: doorPrefix + phone.key,
            name: phone.name,
            here: here(phone.used),
            time: { paired: phone.added, ...seen(phone.used) },
          }))
          const used = yield* lastUsed(older)
          const none = (yield* kv.get(olderKey)) !== OLDER_EXPECTED
          return {
            devices: [...devices.flat(), ...letIn].sort((a, b) => a.time.paired - b.time.paired),
            ...(used === undefined && none ? {} : { older: { ...seen(used), terminals: !off.has(older) } }),
          }
        }),
        remove: Effect.fn("PairedDevices.remove")(function* (id) {
          if (id.startsWith(doorPrefix)) {
            const key = id.slice(doorPrefix.length)
            yield* Effect.promise(() => door.remove(key))
            const pushID = door.pushID(key)
            return yield* pushID ? silence(Push.DeviceID.make(pushID)) : Effect.void
          }
          if (Option.isNone(yield* stored(id))) return
          yield* kv.remove(deviceKey(id))
          yield* kv.remove(usedKey(id))
          yield* kv.remove(PushList.terminalsOffKey(id))
          yield* Effect.forEach(yield* notified(), (entry) => (entry.owner === id ? silence(entry.id) : Effect.void))
        }),
        removeOlder: Effect.fn("PairedDevices.removeOlder")(function* () {
          yield* kv.set(olderKey, yield* Clock.currentTimeMillis)
          yield* kv.remove(usedKey(older))
          yield* Effect.forEach(yield* notified(), (entry) =>
            entry.owner === undefined || entry.owner === older ? silence(entry.id) : Effect.void,
          )
        }),
        allowed,
        terminals: (device) => kv.get(PushList.terminalsOffKey(usedID(device))).pipe(Effect.map((off) => off !== true)),
        setTerminals: Effect.fn("PairedDevices.setTerminals")(function* (device, on) {
          // One that is not on the list, or came in through the account and never has terminals, has nothing to keep.
          if (device !== PAIRED_OLDER_ID && Option.isNone(yield* stored(device))) return
          const key = PushList.terminalsOffKey(device === PAIRED_OLDER_ID ? older : device)
          yield* on ? kv.remove(key) : kv.set(key, true)
        }),
        nameOf: Effect.fn("PairedDevices.nameOf")(function* (device) {
          const entry = device.type === "device" ? yield* stored(device.id) : Option.none()
          return Option.isSome(entry) ? entry.value.name : "A phone"
        }),
        used: Effect.fn("PairedDevices.used")(function* (device, model) {
          const now = yield* Clock.currentTimeMillis
          const id = usedID(device)
          const last = yield* lastUsed(id)
          if (last === undefined || now - last >= USED_EVERY) yield* kv.set(usedKey(id), now)
          if (!model || device.type === "older") return
          const entry = Option.getOrUndefined(yield* stored(id))
          if (entry && entry.model !== model) yield* KV.replace(db, deviceKey(id), { ...entry, model })
        }),
        notifies: Effect.fn("PairedDevices.notifies")(function* (id, name) {
          const device = yield* Current
          yield* kv.set(PushList.ownerKey(id), device === undefined ? "computer" : usedID(device))
          if (device === undefined) return
          // Removed while it was registering: its notifications go too.
          if (!(yield* allowed(device))) return yield* silence(id)
          if (device.type === "older") return
          const entry = Option.getOrUndefined(yield* stored(device.id))
          if (entry === undefined || entry.name === name) return
          // Only while it is on the list: writing it anew could undo a removal made meanwhile.
          yield* KV.replace(db, deviceKey(device.id), { ...entry, name })
        }),
        lend: Effect.fnUntraced(function* (ticket) {
          const device = yield* Current
          if (device === undefined) return
          const now = yield* Clock.currentTimeMillis
          for (const [key, value] of lent) if (value.until <= now) lent.delete(key)
          lent.set(ticket, { device, until: now + LENT_FOR })
        }),
        borrower: (ticket) => lent.get(ticket)?.device,
      })
    }),
  )
}

export const configured = (password: Option.Option<string>) =>
  makeGlobalNode({ service: Service, layer: make(password), deps: [KV.node, Database.node, PushList.node] })

export const node = configured(Option.none())

// An absent time is left out: the API would send `undefined` as null.
const seen = (used: number | undefined) => (used === undefined ? {} : { used })

/** What the list calls a device: the name its app sends, else what its user agent says. */
export function named(sent: string | undefined, agent = "") {
  const name = decode(sent)
  if (name) return name
  if (/okhttp/i.test(agent)) return "Android phone"
  if (/cfnetwork/i.test(agent)) return "iPhone"
  // The order matters: Edge also says Chrome and Safari, Android also says Linux.
  const said = (names: [string, string][]) => names.find(([word]) => agent.includes(word))?.[1]
  const browser = said([
    ["Edg", "Edge"],
    ["OPR", "Opera"],
    ["Firefox", "Firefox"],
    ["Chrome", "Chrome"],
    ["CriOS", "Chrome"],
    ["Safari", "Safari"],
  ])
  const system = said([
    ["iPhone", "iPhone"],
    ["iPad", "iPad"],
    ["Android", "Android"],
    ["Windows", "Windows"],
    ["Mac OS X", "Mac"],
    ["Linux", "Linux"],
  ])
  if (!browser) return "Phone or browser"
  return system ? `${browser} on ${system}` : browser
}

/** What kind of device it is: what its app says, else what the user agent of a browser says. */
export function model(sent: string | undefined, agent = "") {
  const said = decode(sent)
  if (said) return said
  const known = named(undefined, agent)
  return known === "Phone or browser" ? undefined : known
}

function decode(sent: string | undefined) {
  try {
    return decodeURIComponent(sent ?? "")
      .replace(/\p{C}/gu, "")
      .trim()
      .slice(0, 100)
  } catch {
    return ""
  }
}

/**
 * The routes that run, list, show or type into a shell: the person's own terminals, a chat's, and single commands. Read
 * from the route the router matched, never from the address: the two can differ in how they read one.
 */
export const isTerminalRoute = (path: string) =>
  /^\/api\/(pty|shell|experimental\/(terminals|persistent-pty))(\/|$)/.test(path) ||
  /^\/api\/(experimental\/)?session\/:sessionID\/(terminal|shell)(\/|$)/.test(path)

const terminalsOff = () =>
  HttpServerResponse.jsonUnsafe(
    new TerminalsOffError({
      kind: "terminals_off",
      message: "Terminals are turned off for this phone, on the computer's Machines page",
    }),
    { status: 403 },
  )

// This runs before a route is chosen, so it goes by the address: the link and one code, nothing below it.
const pairingLink = new RegExp(`^${PAIRING_CONNECT_PATH.replace(":code", "[^/?#]+")}(?:[?#]|$)`)

/**
 * Lets a paired phone in only while it is on the list, and ends what it has open once it is not: its request, its event
 * stream, its download, its terminal. A ticket or signed address a phone was given counts as that phone.
 */
export const layer = HttpRouter.middleware(
  Effect.gen(function* () {
    const auth = yield* ServerAuth.Config
    const devices = yield* Service
    return (effect) =>
      Effect.gen(function* () {
        if (!ServerAuth.required(auth)) return yield* effect
        const request = yield* HttpServerRequest.HttpServerRequest
        // A pairing link is judged by its code alone: a removed phone or browser still sends its old access with it.
        if (request.method === "GET" && pairingLink.test(request.url)) return yield* effect
        const device = (yield* pairedRequest(request, auth)) ?? ticketDevice(request.url, devices, auth)
        if (device === undefined) return yield* effect
        if (!(yield* devices.allowed(device))) return unauthorizedResponse(request)
        yield* devices.used(device, model(request.headers[PAIRING_MODEL_HEADER], request.headers["user-agent"]))
        const removed = Effect.gen(function* () {
          while (true) {
            yield* Effect.sleep(RECHECK)
            if (!(yield* devices.allowed(device))) return unauthorizedResponse(request)
            yield* devices.used(device)
          }
        })
        return yield* endedBy(effect.pipe(Effect.provideService(Current, device)), removed)
      })
  }),
  { global: true },
)

/** Ends a request, and a stream it answered with, as soon as `end` has an answer of its own. */
const endedBy = <E, R, E2>(
  effect: Effect.Effect<HttpServerResponse.HttpServerResponse, E, R>,
  end: Effect.Effect<HttpServerResponse.HttpServerResponse, E2>,
) =>
  Effect.gen(function* () {
    const response = yield* effect.pipe(Effect.raceFirst(end))
    if (response.body._tag !== "Stream") return response
    return HttpServerResponse.setBody(
      response,
      HttpBody.stream(
        response.body.stream.pipe(Stream.interruptWhen(end)),
        response.body.contentType,
        response.body.contentLength,
      ),
    )
  })

/**
 * Shuts every terminal route for a phone whose switch is off, and ends what it has open there when it is turned off. On
 * the routes themselves, so it runs once the router has decided which one it is.
 */
export const terminalGate = HttpRouter.middleware(
  Effect.gen(function* () {
    const devices = yield* Service
    return (effect) =>
      Effect.gen(function* () {
        const device = yield* Current
        const { route } = yield* HttpRouter.RouteContext
        if (device === undefined || !isTerminalRoute(route.path)) return yield* effect
        if (!(yield* devices.terminals(device))) return terminalsOff()
        const off = Effect.gen(function* () {
          while (yield* devices.terminals(device)) yield* Effect.sleep(RECHECK)
          return terminalsOff()
        })
        return yield* endedBy(effect, off)
      })
  }),
).layer

function ticketDevice(url: string, devices: Interface, auth: ServerAuth.Info) {
  const connect = queryParam(url, PTY_CONNECT_TICKET_QUERY)
  const file = queryParam(url, MACHINE_FILE_TICKET_QUERY)
  const path = queryParam(url, "path")
  const borrower = connect ? devices.borrower(connect) : undefined
  // Both kinds may go by the same parameter name.
  if (borrower) return borrower
  return file && path && ServerAuth.verifyFileTicket(file, path, auth) ? ServerAuth.fileTicketDevice(file) : undefined
}
