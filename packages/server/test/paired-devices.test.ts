import { expect, test } from "bun:test"
import { createECDH } from "node:crypto"
import { Database as Sqlite } from "bun:sqlite"
import path from "node:path"
import { Effect, Option } from "effect"
import { HttpServer } from "effect/http"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { ServerAuth } from "../src/auth"
import { PairedDevices } from "../src/paired-devices"
import { sign } from "../src/pairing-token"
import { ServerProcess } from "../src/process"

const basic = (password: string) => `Basic ${btoa(`opencode:${password}`)}`
const computer = basic("secret")
const config = { password: Option.some("secret"), username: "opencode" }

type Listed = {
  devices: { id: string; name: string; model?: string; here?: boolean; time: { paired: number; used?: number } }[]
  older?: { used?: number; terminals?: boolean }
}

const start = Effect.fnUntraced(function* (database = ":memory:", password = "secret") {
  const computer = basic(password)
  const directory = (yield* tmpdirScoped("openrho-paired-devices-")).path
  const started = yield* ServerProcess.start<never, never>({
    password,
    app: { version: "test-version" },
    database: { path: database },
    models: { fetch: false },
    config: { directory, project: false, content: JSON.stringify({ experimental: { machines: true } }) },
    fs: { filewatcher: false },
    hostname: "127.0.0.1",
    port: 0,
  })
  const base = HttpServer.formatAddress(started.address)
  const call = async (method: string, target: string, authorization?: string, body?: unknown, headers = {}) => {
    const response = await fetch(`${base}${target}`, {
      method,
      headers: { ...(authorization ? { authorization } : {}), "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : undefined }
  }
  return {
    base,
    call,
    pair: async (agent: string, headers = {}) => {
      const code = (await call("POST", "/api/pair", computer)).body.code
      const target = `/auth/connect/${code}`
      const token = (await call("GET", target, undefined, undefined, { "user-agent": agent, ...headers })).body.token
      expect((await call("GET", target)).status).toBe(401)
      return basic(token)
    },
    list: async (): Promise<Listed> => (await call("GET", "/api/pair", computer)).body,
    // An event stream, and whether it still runs.
    listen: async (authorization: string) => {
      const response = await fetch(`${base}/api/event`, { headers: { authorization } })
      expect(response.status).toBe(200)
      const reader = response.body!.getReader()
      await reader.read()
      const state = { open: true }
      const ended = (async () => {
        try {
          while (!(await reader.read()).done);
        } catch {}
        state.open = false
      })()
      return { state, ended, stop: () => reader.cancel().catch(() => {}) }
    },
  }
})

/** Signs a phone up for notifications. */
function register(server: Effect.Success<ReturnType<typeof start>>, id: string, name: string, authorization: string) {
  const key = createECDH("prime256v1")
  key.generateKeys()
  return server.call("PUT", `/api/experimental/push/device/${id}`, authorization, {
    callbackURL: "https://relay.example.com/v2/notify/sealed",
    expiresAt: Date.now() + 86_400_000,
    publicKey: key.getPublicKey("base64"),
    platform: "android",
    name,
  })
}

it.live("a paired phone never moves the computer's provider keys into an account, or out of one", () =>
  Effect.gen(function* () {
    const server = yield* start()
    const phone = yield* Effect.promise(() => server.pair("Pixel"))
    const target = "/api/experimental/provider/one-key/groq"
    for (const [method, path] of [
      ["POST", target],
      ["DELETE", `${target}?account=x`],
    ] as const) {
      const answer = yield* Effect.promise(() =>
        server.call(method, path, phone, method === "POST" ? { account: "x" } : undefined),
      )
      expect(answer).toMatchObject({ status: 403, body: { message: "Do this at the computer that has the keys" } })
    }
  }),
)

/** Makes a database look in use since before the list existed: it has no word about older phones. */
function usedBefore(file: string) {
  const db = new Sqlite(file)
  db.run("delete from kv where key like 'pairing:%'")
  db.run("insert into kv (key, value, time_created, time_updated) values ('was:here', '1', 1, 1)")
  db.close()
}

const within = <A>(promise: Promise<A>, ms: number, what: string) =>
  Promise.race([
    promise,
    new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`${what}: not within ${ms} ms`)), ms)),
  ])

it.live(
  "a removed phone is out within a second, its open stream too, and the others stay",
  () =>
    Effect.gen(function* () {
      const server = yield* start()
      yield* Effect.promise(async () => {
        const lost = await server.pair("okhttp/5.1.0", {
          "x-opencode-device-name": encodeURIComponent("Robin’s Pixel 9"),
        })
        const mine = await server.pair("OpenRho/121 CFNetwork/3860.100.1 Darwin/25.0.0")
        const browser = await server.pair("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/143.0 Safari/537.36")
        const before = await server.list()
        expect(before.devices.map((device) => device.name)).toEqual(["Robin’s Pixel 9", "iPhone", "Chrome on Windows"])
        expect(before.older).toBeUndefined()
        expect(before.devices[0].time.used).toBeUndefined()

        const theirs = await server.listen(lost)
        const ours = await server.listen(mine)
        expect((await server.list()).devices[0].time.used).toBeGreaterThan(Date.now() - 10_000)

        const at = Date.now()
        expect((await server.call("DELETE", `/api/pair/${before.devices[0].id}`, computer)).status).toBe(204)
        expect((await server.call("GET", "/api/info", lost)).status).toBe(401)
        await within(theirs.ended, 1000, "the lost phone's stream")
        expect(Date.now() - at).toBeLessThan(1000)

        await new Promise((resolve) => setTimeout(resolve, 1200))
        expect(ours.state.open).toBe(true)
        expect((await server.call("GET", "/api/info", mine)).status).toBe(200)
        expect((await server.call("GET", "/api/info", browser)).status).toBe(200)
        expect((await server.list()).devices.map((device) => device.name)).toEqual(["iPhone", "Chrome on Windows"])
        await ours.stop()
      })
    }),
  30_000,
)

it.live(
  "a removed phone's open terminal ends, and the links it was given stop working",
  () =>
    Effect.gen(function* () {
      const server = yield* start()
      const directory = (yield* tmpdirScoped("openrho-paired-terminal-")).path
      yield* Effect.promise(async () => {
        const at = `?location%5Bdirectory%5D=${encodeURIComponent(directory)}`
        const open = async (authorization: string) => {
          const pty = (await server.call("POST", `/api/pty${at}`, computer, { command: "/bin/cat", args: [] })).body
            .data
          const token = await server.call("POST", `/api/pty/${pty.id}/connect-token${at}`, authorization, undefined, {
            "x-opencode-ticket": "1",
          })
          expect(token.status).toBe(200)
          const url = `${server.base.replace("http", "ws")}/api/pty/${pty.id}/connect${at}&ticket=${token.body.data.ticket}`
          const socket = new WebSocket(url)
          await new Promise((resolve, reject) => {
            socket.onopen = resolve
            socket.onerror = reject
          })
          const closed = new Promise<void>((resolve) => (socket.onclose = () => resolve()))
          return { socket, closed }
        }
        const file = `/api/experimental/machine/file/ticket?path=${encodeURIComponent("gpu:/tmp/note.txt")}`
        const [lost, mine] = [await server.pair("okhttp/5.1.0"), await server.pair("okhttp/5.1.0")]
        const [theirs, ours] = [await open(lost), await open(mine)]
        const link = (await server.call("POST", file, lost)).body.data.url
        const kept = (await server.call("POST", file, mine)).body.data.url
        const read = async (url: string) => (await fetch(`${server.base}${url}`)).status
        // Let in, and then there is no such machine.
        expect([await read(link), await read(kept)]).toEqual([404, 404])

        await server.call("DELETE", `/api/pair/${(await server.list()).devices[0].id}`, computer)
        await within(theirs.closed, 1000, "the lost phone's terminal")
        // Neither its own link nor one with the phone's name cut off.
        expect([await read(link), await read(link.slice(0, link.lastIndexOf(".")))]).toEqual([401, 401])
        expect(await read(kept)).toBe(404)
        expect(ours.socket.readyState).toBe(WebSocket.OPEN)
        ours.socket.close()
      })
    }),
  30_000,
)

it.live(
  "a removed phone or browser comes back with a new code, and with nothing else",
  () =>
    Effect.gen(function* () {
      const server = yield* start()
      yield* Effect.promise(async () => {
        const code = async () => (await server.call("POST", "/api/pair", computer)).body.code as string
        const open = (target: string, cookie?: string) =>
          fetch(`${server.base}${target}`, {
            headers: { accept: "text/html", ...(cookie ? { cookie } : {}) },
            redirect: "manual",
          })
        const cookieOf = (response: Response) => response.headers.get("set-cookie")!.split(";")[0]

        const phone = await server.pair("okhttp/5.1.0")
        const browser = cookieOf(await open(`/auth/connect/${await code()}`))
        expect((await open("/api/session", browser)).status).toBe(200)
        for (const device of (await server.list()).devices)
          await server.call("DELETE", `/api/pair/${device.id}`, computer)

        // What it still holds opens nothing, a wrong code neither.
        expect((await open("/api/session", browser)).status).toBe(401)
        expect((await open("/auth/connect/wrong", browser)).status).toBe(401)
        expect((await server.call("GET", "/auth/connect/wrong", phone)).status).toBe(401)
        for (const target of [
          "/auth/connect/../../api/session",
          "/auth/connect/..%2f..%2fapi%2fsession",
          "/api/session?/auth/connect/x",
        ])
          expect([target, (await open(target, browser)).status]).toEqual([target, 401])
        expect((await server.list()).devices).toEqual([])

        const again = await open(`/auth/connect/${await code()}`, browser)
        expect(again.status).toBe(302)
        expect((await open("/api/session", cookieOf(again))).status).toBe(200)
        const paired = await server.call("GET", `/auth/connect/${await code()}`, phone)
        expect(paired.status).toBe(200)
        expect((await server.call("GET", "/api/session", basic(paired.body.token))).status).toBe(200)

        // The access that was removed stays removed.
        expect((await open("/api/session", browser)).status).toBe(401)
        expect((await server.call("GET", "/api/session", phone)).status).toBe(401)
        expect((await server.list()).devices).toHaveLength(2)
      })
    }),
  30_000,
)

it.live(
  "a phone may not pair another, see the list or remove anyone",
  () =>
    Effect.gen(function* () {
      const server = yield* start()
      yield* Effect.promise(async () => {
        const phone = await server.pair("okhttp/5.1.0")
        const id = (await server.list()).devices[0].id
        for (const [method, target] of [
          ["POST", "/api/pair"],
          ["GET", "/api/pair"],
          ["DELETE", `/api/pair/${id}`],
          ["DELETE", "/api/pair/older"],
        ]) {
          const answer = await server.call(method, target, phone)
          expect([method, target, answer.status]).toEqual([method, target, 403])
        }
        expect((await server.list()).devices).toHaveLength(1)
      })
    }),
  30_000,
)

it.live(
  "phones paired before the list go on until they are removed together, also across a restart",
  () =>
    Effect.gen(function* () {
      const file = path.join((yield* tmpdirScoped("openrho-paired-older-")).path, "test.db")
      const old = basic(ServerAuth.issueSession(config, Date.now() - 60_000) ?? "")
      yield* Effect.scoped(start(file))
      usedBefore(file)
      yield* Effect.scoped(
        Effect.gen(function* () {
          const server = yield* start(file)
          yield* Effect.promise(async () => {
            expect((await server.list()).older).toEqual({ terminals: true })
            // Nobody signed this link.
            const forged = "path=gpu%3A%2Fa&ticket=9999999999.x.older-9999999999999"
            expect((await server.call("GET", `/api/experimental/machine/file/read?${forged}`)).status).toBe(401)
            expect((await server.list()).older).toEqual({ terminals: true })
            expect((await server.call("GET", "/api/info", old)).status).toBe(200)
            expect((await server.list()).older?.used).toBeGreaterThan(Date.now() - 10_000)
            const fresh = await server.pair("okhttp/5.1.0")
            // A link the version before this one gave out: signed, and it does not say for whom.
            const stamp = Math.floor(Date.now() / 1000) + ServerAuth.FILE_TICKET_TTL_SECONDS - 60
            const signature = sign("secret", `${stamp}\ngpu:/a.png`, "opencode-machine-file-v1")
            const link = `/api/experimental/machine/file/read?path=gpu%3A%2Fa.png&ticket=${stamp}.${signature}`
            const ours = (await server.call("POST", "/api/experimental/machine/file/ticket?path=gpu:/a.png", computer))
              .body.data.url
            expect((await server.call("GET", link)).status).toBe(404)
            expect((await server.call("PUT", "/api/pair/older/terminals", computer, { on: false })).status).toBe(204)
            expect((await server.list()).older?.terminals).toBe(false)
            const stream = await server.listen(old)
            expect((await server.call("DELETE", "/api/pair/older", computer)).status).toBe(204)
            expect((await server.call("GET", "/api/info", old)).status).toBe(401)
            await within(stream.ended, 1000, "the older phone's stream")
            expect((await server.call("GET", link)).status).toBe(401)
            expect((await server.call("GET", ours)).status).toBe(404)
            expect((await server.call("GET", "/api/info", fresh)).status).toBe(200)
            expect((await server.list()).older).toBeUndefined()
          })
        }),
      )
      const again = yield* start(file)
      yield* Effect.promise(async () => {
        expect((await again.call("GET", "/api/info", old)).status).toBe(401)
        expect((await again.list()).devices.map((device) => device.name)).toEqual(["Android phone"])
      })
    }),
  60_000,
)

it.live(
  "a removed phone gets no more notifications, the others do",
  () =>
    Effect.gen(function* () {
      const server = yield* start()
      yield* Effect.promise(async () => {
        const [lost, mine] = [await server.pair("okhttp/5.1.0"), await server.pair("okhttp/5.1.0")]
        const ids = ["12345678-1234-1234-1234-123456789abc", "12345678-1234-1234-1234-123456789abd"]
        expect((await register(server, ids[0], "Pixel 9", lost)).status).toBe(200)
        expect((await register(server, ids[1], "Pixel 7", mine)).status).toBe(200)
        const { devices } = await server.list()
        expect(devices.map((device) => device.name)).toEqual(["Pixel 9", "Pixel 7"])
        await server.call("DELETE", `/api/pair/${devices[0].id}`, computer)
        const left = (await server.call("GET", "/api/experimental/push", computer)).body.data.devices
        expect(left.map((device: { name: string }) => device.name)).toEqual(["Pixel 7"])
      })
    }),
  30_000,
)

it.live("says what kind of device it is and whether it is here now", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const server = yield* start()
      yield* Effect.promise(async () => {
        const phone = await server.pair("okhttp/5", { "x-opencode-device-name": encodeURIComponent("My phone") })
        await server.pair("okhttp/5", { "x-opencode-device-name": "Color 8" })
        const seen = async (name: string) => {
          const found = (await server.list()).devices.find((device) => device.name === name)
          return [found?.model, found?.here]
        }
        expect(await seen("Color 8")).toEqual([undefined, false])
        await server.call("GET", "/api/session", phone, undefined, { "x-openrho-device-model": "iPhone%2016%20Pro" })
        expect(await seen("My phone")).toEqual(["iPhone 16 Pro", true])
        expect(await seen("Color 8")).toEqual([undefined, false])
      })
    }),
  ),
)

test("names a device by its app, else by its browser and system", () => {
  const webkit = "AppleWebKit/537.36 (KHTML, like Gecko)"
  const names = [
    ["OpenRho/121 CFNetwork/3860.100.1 Darwin/25.0.0", "iPhone"],
    ["okhttp/5.1.0", "Android phone"],
    [`Mozilla/5.0 (Windows NT 10.0; Win64; x64) ${webkit} Chrome/143.0 Safari/537.36 Edg/143.0`, "Edge on Windows"],
    [`Mozilla/5.0 (Linux; Android 10; K) ${webkit} Chrome/143.0 Mobile Safari/537.36`, "Chrome on Android"],
    [`Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) ${webkit} Version/26.1 Safari/604.1`, "Safari on iPhone"],
    ["Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0", "Firefox on Linux"],
    ["curl/8.5.0", "Phone or browser"],
  ]
  for (const [agent, name] of names) expect(PairedDevices.named(undefined, agent)).toBe(name)
  expect(PairedDevices.named("%E0%A4%A", "okhttp/5.1.0")).toBe("Android phone")
  expect(PairedDevices.named("Kim%0A%E2%80%AE", undefined)).toBe("Kim")
})

it.live(
  "servers with different passwords on one database remove only their own older phones",
  () =>
    Effect.gen(function* () {
      const file = path.join((yield* tmpdirScoped("openrho-paired-shared-")).path, "test.db")
      yield* Effect.scoped(start(file))
      usedBefore(file)
      const old = (password: string) =>
        basic(ServerAuth.issueSession({ ...config, password: Option.some(password) }, Date.now() - 60_000) ?? "")
      const here = yield* start(file, "secret")
      const there = yield* start(file, "other")
      yield* Effect.promise(async () => {
        expect((await here.call("GET", "/api/info", old("secret"))).status).toBe(200)
        expect((await there.call("GET", "/api/info", old("other"))).status).toBe(200)
        expect((await here.call("DELETE", "/api/pair/older", computer)).status).toBe(204)
        expect((await here.call("GET", "/api/info", old("secret"))).status).toBe(401)
        // Paired while this computer's clock was a year ahead.
        const ahead = ServerAuth.issueSession(config, Date.now() + 365 * 86_400_000) ?? ""
        expect((await here.call("GET", "/api/info", basic(ahead))).status).toBe(401)
        expect((await there.call("GET", "/api/info", old("other"))).status).toBe(200)
        expect([(await here.list()).older, (await there.list()).older?.used !== undefined]).toEqual([undefined, true])
      })
    }),
  60_000,
)

it.live(
  "after a new password there are no older phones to show",
  () =>
    Effect.gen(function* () {
      const file = path.join((yield* tmpdirScoped("openrho-paired-password-")).path, "test.db")
      yield* Effect.scoped(start(file))
      usedBefore(file)
      yield* Effect.scoped(
        Effect.gen(function* () {
          const server = yield* start(file)
          yield* Effect.promise(async () => expect((await server.list()).older).toEqual({ terminals: true }))
        }),
      )
      const server = yield* start(file, "new")
      yield* Effect.promise(async () => expect(await server.list()).toEqual({ devices: [] }))
    }),
  60_000,
)

it.live(
  "a removal by one server while another starts stays",
  () =>
    Effect.gen(function* () {
      const file = path.join((yield* tmpdirScoped("openrho-paired-race-")).path, "test.db")
      yield* Effect.scoped(start(file))
      usedBefore(file)
      const old = basic(ServerAuth.issueSession(config, Date.now() - 60_000) ?? "")
      // The other server's removal lands after this one has looked for the mark and right before it writes its own.
      const db = new Sqlite(file)
      db.run(`create trigger removal before insert on kv when new.key like 'pairing:older:%' begin
        insert or ignore into kv (key, value, time_created, time_updated) values (new.key, '${Date.now()}', 1, 1);
      end`)
      yield* Effect.scoped(
        Effect.gen(function* () {
          const server = yield* start(file)
          yield* Effect.promise(async () => {
            expect((await server.call("GET", "/api/info", old)).status).toBe(401)
            expect((await server.list()).older).toBeUndefined()
          })
        }),
      )
      db.run("drop trigger removal")
      db.close()
      const again = yield* start(file)
      yield* Effect.promise(async () => expect((await again.call("GET", "/api/info", old)).status).toBe(401))
    }),
  60_000,
)

it.live(
  "a phone removed while it sends its name does not come back",
  () =>
    Effect.gen(function* () {
      const file = path.join((yield* tmpdirScoped("openrho-paired-name-")).path, "test.db")
      const server = yield* start(file)
      yield* Effect.promise(async () => {
        const lost = await server.pair("okhttp/5.1.0")
        // The removal lands after the server has read the phone's entry and right before it writes the new name.
        const db = new Sqlite(file)
        for (const write of ["insert", "update"])
          db.run(`create trigger removal_${write} before ${write} on kv when new.key like 'pairing:device:%' begin
            delete from kv where key = new.key;
          end`)
        await register(server, "12345678-1234-1234-1234-123456789abc", "Pixel 9", lost)
        db.close()
        expect((await server.call("GET", "/api/info", lost)).status).toBe(401)
        expect((await server.list()).devices).toEqual([])
      })
    }),
  30_000,
)
