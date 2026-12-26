import { expect } from "bun:test"
import { createECDH, randomBytes } from "node:crypto"
import path from "node:path"
import { Effect } from "effect"
import { HttpServer } from "effect/http"
import * as KeyDoor from "@openrho/core/rho/key-door"
import { remoteHandler } from "@openrho/core/rho/remote"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { PairedDevices } from "../src/paired-devices"
import { ServerProcess } from "../src/process"

const basic = `Basic ${btoa("opencode:secret")}`
const start = Effect.fnUntraced(function* (home: string, database: string) {
  const directory = (yield* tmpdirScoped("push-hang-up-config-")).path
  const started = yield* ServerProcess.start<never, never>({
    password: "secret",
    app: { version: "test-version" },
    database: { path: database },
    models: { fetch: false },
    config: { directory, project: false },
    fs: { filewatcher: false },
    hostname: "127.0.0.1",
    port: 0,
  }).pipe(Effect.provideService(PairedDevices.Home, home))
  const base = HttpServer.formatAddress(started.address)
  const api = (p: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    headers.set("authorization", basic)
    return fetch(`${base}${p}`, { ...init, headers })
  }
  const json = async (method: string, p: string, body?: unknown) => {
    const r = await api(p, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const t = await r.text()
    return { status: r.status, body: t ? JSON.parse(t) : undefined }
  }
  return {
    api,
    json,
    ids: async () =>
      (await json("GET", "/api/experimental/push")).body.data.devices.map((d: { id: string }) => d.id) as string[],
  }
})
type Server = Effect.Success<ReturnType<typeof start>>
const at = (p: string) => `/api/experimental/key-door${p}`

async function letIn(s: Server) {
  const keys = KeyDoor.newKeys()
  const hello = { phoneKey: keys.publicKey, phoneNonce: randomBytes(32).toString("base64url"), name: "Phone" }
  await s.json("POST", at("/open"))
  await s.json("POST", at("/start"))
  const reveal = (await s.json("POST", at("/offer"), hello)).body
  await s.json("POST", at("/type"), { digits: KeyDoor.digits({ ...reveal, ...hello }) })
  return keys
}
const signOn = () =>
  JSON.stringify({
    name: "Phone",
    platform: "ios",
    callbackURL: "https://relay.invalid/one",
    expiresAt: Date.now() + 86_400_000,
    publicKey: createECDH("prime256v1").generateKeys("base64"),
  })
function put(home: string, keys: KeyDoor.Keys, signal?: AbortSignal) {
  const door = KeyDoor.doorOf(home)
  const own = `/api/experimental/push/device/${door.pushID(keys.publicKey)}`
  const body = signOn()
  const box = KeyDoor.seal(keys, door.lock()!, { action: "ask", text: KeyDoor.asked("PUT", own, Buffer.from(body)) })
  return new Request(`http://machine${own}`, {
    method: "PUT",
    body,
    signal,
    headers: {
      "content-type": "application/json",
      [KeyDoor.ASK_HEADER]: Buffer.from(JSON.stringify(box)).toString("base64url"),
    },
  })
}
const none = async () => new Response(null, { status: 404 })

it.live(
  "removed while it signs on, and the phone hangs up: no notices stay",
  () =>
    Effect.gen(function* () {
      const home = (yield* tmpdirScoped("push-hang-up-")).path
      const dbs = (yield* tmpdirScoped("push-hang-up-db-")).path
      const s = yield* start(home, path.join(dbs, "a.db"))
      yield* Effect.promise(async () => {
        const keys = await letIn(s)
        const stop = new AbortController()
        // The removal is over before the sign-on is written; the line drops once it is written, before the answer is read.
        const api = async (p: string, init: RequestInit = {}) => {
          if (init.method !== "PUT") return s.api(p, init)
          await s.json("DELETE", at("/phone/") + keys.publicKey)
          await s.api(p, { ...init, signal: undefined })
          stop.abort()
          throw new DOMException("aborted", "AbortError")
        }
        await remoteHandler(api, none, { door: KeyDoor.doorOf(home) })(put(home, keys, stop.signal)).catch(() => {})
        expect(await s.ids()).toEqual([])
      })
    }),
  60_000,
)

it.live(
  "removed while it signs on, the check after it never runs: the next start ends them",
  () =>
    Effect.gen(function* () {
      const home = (yield* tmpdirScoped("push-hang-up-")).path
      const db = path.join((yield* tmpdirScoped("push-hang-up-db-")).path, "a.db")
      yield* Effect.scoped(
        start(home, db).pipe(
          Effect.flatMap((s) =>
            Effect.promise(async () => {
              const keys = await letIn(s)
              const api = async (p: string, init: RequestInit = {}) => {
                if (init.method !== "PUT") return s.api(p, init)
                await s.json("DELETE", at("/phone/") + keys.publicKey)
                const answer = await s.api(p, { ...init, signal: undefined })
                if (init.signal) throw new DOMException("aborted", "AbortError")
                return answer
              }
              await remoteHandler(api, none, { door: KeyDoor.doorOf(home) })(
                put(home, keys, new AbortController().signal),
              ).catch(() => {})
            }),
          ),
        ),
      )
      const again = yield* start(home, db)
      expect(yield* Effect.promise(() => again.ids())).toEqual([])
    }),
  60_000,
)

it.live(
  "the computer's server ends right after the sign-on is written: the next start ends them",
  () =>
    Effect.gen(function* () {
      const home = (yield* tmpdirScoped("push-hang-up-")).path
      const db = path.join((yield* tmpdirScoped("push-hang-up-db-")).path, "a.db")
      yield* Effect.scoped(
        start(home, db).pipe(
          Effect.flatMap((s) =>
            Effect.promise(async () => {
              const keys = await letIn(s)
              let over = false
              const api = async (p: string, init: RequestInit = {}) => {
                if (over) throw new TypeError("fetch failed")
                if (init.method !== "PUT") return s.api(p, init)
                await s.json("DELETE", at("/phone/") + keys.publicKey)
                await s.api(p, init)
                over = true
                throw new TypeError("fetch failed")
              }
              await remoteHandler(api, none, { door: KeyDoor.doorOf(home) })(put(home, keys)).catch(() => {})
              expect(await s.ids()).toHaveLength(1)
            }),
          ),
        ),
      )
      const again = yield* start(home, db)
      expect(yield* Effect.promise(() => again.ids())).toEqual([])
    }),
  60_000,
)
