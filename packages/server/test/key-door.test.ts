import { expect } from "bun:test"
import { createECDH, randomBytes } from "node:crypto"
import path from "node:path"
import { Effect } from "effect"
import { HttpServer } from "effect/http"
import * as KeyDoor from "@openrho/core/rho/key-door"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { PairedDevices } from "../src/paired-devices"
import { ServerProcess } from "../src/process"

const basic = (password: string) => `Basic ${btoa(`opencode:${password}`)}`

const start = Effect.fnUntraced(function* (home: string, password: string, database = ":memory:") {
  const directory = (yield* tmpdirScoped("openrho-key-door-config-")).path
  const started = yield* ServerProcess.start<never, never>({
    password,
    app: { version: "test-version" },
    database: { path: database },
    models: { fetch: false },
    config: { directory, project: false },
    fs: { filewatcher: false },
    hostname: "127.0.0.1",
    port: 0,
  }).pipe(Effect.provideService(PairedDevices.Home, home))
  const base = HttpServer.formatAddress(started.address)
  return async (method: string, path: string, body?: unknown, authorization = basic(password)) => {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: { ...(authorization ? { authorization } : {}), "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await response.text()
    return { status: response.status, text, body: text ? JSON.parse(text) : undefined }
  }
})
type Call = Effect.Success<ReturnType<typeof start>>

const at = (path: string) => `/api/experimental/key-door${path}`

/** The phone's half, over `call`; the digits are typed over `computer`. */
async function letIn(computer: Call, call: Call = computer) {
  const keys = KeyDoor.newKeys()
  const hello = { phoneKey: keys.publicKey, phoneNonce: randomBytes(32).toString("base64url"), name: "Robin’s iPhone" }
  expect((await computer("POST", at("/open"))).body.open).toBe(true)
  const { commitment } = (await call("POST", at("/start"))).body
  const reveal = (await call("POST", at("/offer"), hello)).body
  expect(KeyDoor.commit(reveal.computerKey, reveal.computerNonce)).toBe(commitment)
  const typed = await computer("POST", at("/type"), { digits: KeyDoor.digits({ ...reveal, ...hello }) })
  expect(typed.body).toEqual({
    result: "allowed",
    name: "Robin’s iPhone",
    answer: KeyDoor.answer({ ...reveal, ...hello }),
  })
  const send = async (request: KeyDoor.Request) =>
    call("POST", at("/send"), KeyDoor.seal(keys, (await call("GET", at("/lock"))).body, request))
  return { keys, send }
}

it.live(
  "a let-in phone adds and picks a key; the key is never given back; removing the phone from the one list ends it",
  () =>
    Effect.gen(function* () {
      const home = (yield* tmpdirScoped("openrho-key-door-")).path
      const computer = yield* start(home, "secret")
      yield* Effect.promise(async () => {
        const { send } = await letIn(computer)
        const secret = "sk-test-SYNTHETIC-not-a-key"
        const added = await send({ action: "add", provider: "openai", text: secret })
        expect(added).toMatchObject({ status: 204 })
        expect((await send({ action: "add", provider: "openai", text: "sk-test-the-second-one" })).status).toBe(204)
        const saved = async () =>
          (await computer("GET", "/api/credential")).body.data.map(
            (item: { id: string; label: string; active: boolean; value: { key: string } }) => ({
              id: item.id,
              label: item.label,
              active: item.active,
              key: item.value.key,
            }),
          )
        const [first, second] = (await saved()).sort((a: { key: string }) => (a.key === secret ? -1 : 1))
        expect(first).toMatchObject({ label: "Added from Robin’s iPhone", key: secret, active: false })
        expect(second.active).toBe(true)
        expect((await send({ action: "pick", provider: "openai", text: first.id })).status).toBe(204)
        expect((await saved()).find((item: { id: string }) => item.id === first.id).active).toBe(true)

        const elsewhere = await send({ action: "pick", provider: "google", text: first.id })
        expect(elsewhere.body).toMatchObject({ kind: "key_gone" })
        const unknown = await send({
          action: "add",
          provider: "no-such-provider" as "openai",
          text: "sk-test-SYNTHETIC-unknown",
        })
        expect(unknown.status).toBe(400)
        const odd = await send({ action: "add", provider: "openai", text: "not a key SYNTHETIC" })
        expect(odd.body).toMatchObject({ kind: "key_format" })
        expect(odd.text).not.toContain("SYNTHETIC")
        expect((await computer("GET", "/api/integration")).text).not.toContain("SYNTHETIC")

        const listed = (await computer("GET", "/api/pair")).body.devices
        expect(listed.map((device: { name: string }) => device.name)).toEqual(["Robin’s iPhone"])
        expect((await computer("DELETE", `/api/pair/${encodeURIComponent(listed[0].id)}`)).status).toBe(204)
        expect((await computer("GET", "/api/pair")).body.devices).toEqual([])
        expect((await computer("GET", at("/lock"))).status).toBe(403)
      })
    }),
  60_000,
)

it.live(
  "taking a let-in phone off the list ends the notices it signed on for from away, whichever of the two lists it was",
  () =>
    Effect.gen(function* () {
      const home = (yield* tmpdirScoped("openrho-key-door-")).path
      const computer = yield* start(home, "secret")
      yield* Effect.promise(async () => {
        const notified = async () => (await computer("GET", "/api/experimental/push")).body.data.devices.length
        for (const list of ["/api/pair/door:", at("/phone/")]) {
          const { keys } = await letIn(computer)
          const push = createECDH("prime256v1")
          const signed = await computer(
            "PUT",
            `/api/experimental/push/device/${KeyDoor.doorOf(home).pushID(keys.publicKey)}`,
            {
              name: "Robin’s iPhone",
              platform: "ios",
              callbackURL: "https://relay.invalid/one",
              expiresAt: Date.now() + 60_000,
              publicKey: push.generateKeys("base64"),
            },
          )
          expect(signed.status).toBe(200)
          expect(await notified()).toBe(1)
          expect((await computer("DELETE", list + encodeURIComponent(keys.publicKey))).status).toBe(204)
          expect(await notified()).toBe(0)
        }
      })
    }),
  60_000,
)

it.live(
  "a new password ends the notices of the phones that were let in, and of no other",
  () =>
    Effect.gen(function* () {
      const home = (yield* tmpdirScoped("openrho-key-door-")).path
      const database = path.join((yield* tmpdirScoped("openrho-key-door-db-")).path, "test.db")
      const push = createECDH("prime256v1")
      const signed = {
        name: "iPhone",
        platform: "ios",
        callbackURL: "https://relay.invalid/one",
        expiresAt: Date.now() + 60_000,
        publicKey: push.generateKeys("base64"),
      }
      const another = "0a000000-0000-4000-8000-000000000001"
      const ids = async (computer: Call) =>
        (await computer("GET", "/api/experimental/push")).body.data.devices.map((device: { id: string }) => device.id)
      const before = Effect.gen(function* () {
        const computer = yield* start(home, "secret", database)
        return yield* Effect.promise(async () => {
          const { keys } = await letIn(computer)
          const id = KeyDoor.doorOf(home).pushID(keys.publicKey)!
          for (const each of [id, another])
            expect((await computer("PUT", `/api/experimental/push/device/${each}`, signed)).status).toBe(200)
          // Another phone, also paired at home, signs on there under the same kind of id: from away first, then again.
          const athome = KeyDoor.doorOf(home).pushID((await letIn(computer)).keys.publicKey)!
          const code = (await computer("POST", "/api/pair")).body.code
          const token = (await computer("GET", `/auth/connect/${code}`, undefined, "")).body.token
          for (const by of [undefined, basic(token)])
            expect((await computer("PUT", `/api/experimental/push/device/${athome}`, signed, by)).status).toBe(200)
          return [id, athome]
        })
      })
      const letInIds = yield* Effect.scoped(before)
      const again = yield* Effect.scoped(
        start(home, "secret", database).pipe(Effect.flatMap((computer) => Effect.promise(() => ids(computer)))),
      )
      expect(again.toSorted()).toEqual([...letInIds, another].toSorted())
      yield* Effect.promise(() => KeyDoor.doorOf(home).reset())
      const computer = yield* start(home, "another secret", database)
      expect(yield* Effect.promise(() => ids(computer))).toEqual([another])
    }),
  60_000,
)

it.live(
  "a phone that scanned the computer's code is let in and knows the computer, over the same two routes",
  () =>
    Effect.gen(function* () {
      const home = (yield* tmpdirScoped("openrho-key-door-")).path
      const computer = yield* start(home, "secret")
      yield* Effect.promise(async () => {
        const code = KeyDoor.scanned((await computer("POST", at("/open"))).body.link)!
        const keys = KeyDoor.newKeys()
        const hello = {
          phoneKey: keys.publicKey,
          phoneNonce: randomBytes(32).toString("base64url"),
          name: "Robin’s iPhone",
        }
        const offer = { ...hello, proof: KeyDoor.scanProof(code, hello) }
        expect((await computer("POST", at("/offer"), { ...offer, name: "Another" })).status).toBe(403)
        const reveal = await computer("POST", at("/offer"), offer)
        expect(reveal.body).toMatchObject({ computerKey: code.computerKey, proof: KeyDoor.scanAnswer(code, hello) })
        expect(reveal.text).not.toContain(code.secret)
        expect((await computer("POST", at("/offer"), offer)).status).toBe(403)
        expect((await computer("GET", at(""))).body).toMatchObject({
          open: false,
          added: "Robin’s iPhone",
          done: false,
        })
        const stranger = KeyDoor.seal(KeyDoor.newKeys(), (await computer("GET", at("/lock"))).body, {
          action: "ask",
          text: "here",
        })
        expect((await computer("POST", at("/send"), stranger)).status).toBe(403)
        expect((await computer("GET", at(""))).body.done).toBe(false)
        const here = KeyDoor.seal(keys, (await computer("GET", at("/lock"))).body, { action: "ask", text: "here" })
        expect((await computer("POST", at("/send"), here)).status).toBe(204)
        expect((await computer("GET", at(""))).body).toMatchObject({ open: false, added: "Robin’s iPhone", done: true })
        const lock = (await computer("GET", at("/lock"))).body
        expect(lock.computerKey).toBe(code.computerKey)
        const box = KeyDoor.seal(keys, lock, { action: "add", provider: "openai", text: "sk-test-SYNTHETIC-scanned" })
        expect((await computer("POST", at("/send"), box)).status).toBe(204)
      })
    }),
  60_000,
)

it.live(
  "a paired phone can't open the door, type digits or read who waits",
  () =>
    Effect.gen(function* () {
      const home = (yield* tmpdirScoped("openrho-key-door-")).path
      const computer = yield* start(home, "secret")
      yield* Effect.promise(async () => {
        const code = (await computer("POST", "/api/pair")).body.code
        const token = basic((await computer("GET", `/auth/connect/${code}`, undefined, "")).body.token)
        const phone: Call = (method, path, body) => computer(method, path, body, token)
        for (const [method, path, body] of [
          ["GET", ""],
          ["POST", "/open"],
          ["POST", "/close"],
          ["POST", "/type", { digits: "000000" }],
        ] as const) {
          expect({ path, status: (await phone(method, at(path), body)).status }).toEqual({ path, status: 403 })
        }
        // Its own half it may do, at home as from away.
        const stranger = KeyDoor.newKeys()
        const { keys, send } = await letIn(computer, phone)
        const lock = (await phone("GET", at("/lock"))).body
        const amIIn = async (who: KeyDoor.Keys) =>
          (await phone("POST", at("/send"), KeyDoor.seal(who, lock, { action: "ask", text: "let in?" }))).status
        expect(await amIIn(keys)).toBe(204)
        expect(await amIIn(stranger)).toBe(403)
        expect((await send({ action: "add", provider: "google", text: "AIza-SYNTHETIC-not-a-key" })).status).toBe(204)
      })
    }),
  60_000,
)
