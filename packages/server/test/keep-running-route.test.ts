import { Database as Sqlite } from "bun:sqlite"
import { execFileSync } from "node:child_process"
import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { Automation } from "@openrho/core/automation"
import { AutomationTable } from "@openrho/core/automation/sql"
import { Database } from "@openrho/core/database/database"
import { KeepRunning } from "@openrho/core/keep-running/service"
import { Location } from "@openrho/core/location"
import type { ComputerCall } from "@openrho/core/rho/computers"
import { remoteHandler } from "@openrho/core/rho/remote"
import { remoteRouteAllowed } from "@openrho/core/rho/remote-routes"
import { AbsolutePath } from "@openrho/core/schema"
import { Session } from "@openrho/core/session"
import { SessionMessage } from "@openrho/core/session/message"
import { SessionTransfer } from "@openrho/core/session/transfer"
import { Global } from "@openrho/util/global"
import { Context, DateTime, Effect, Exit, Scope } from "effect"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

const password = "synthetic-password"
const basic = `Basic ${btoa(`opencode:${password}`)}`
const SERVER = { id: "22222222-2222-4222-8222-222222222222", name: "My server" }
const SECOND = { id: "33333333-3333-4333-8333-333333333333", name: "My new server" }
const LONG = 120_000

type Handler = (request: Request) => Promise<Response>
/** The line between the two: what it lets through, and what it does with an answer. */
type Wire = {
  handler?: Handler
  /** Other servers, by their id. */
  others?: Record<string, Handler>
  down?: boolean
  calls: string[]
  cut?: (path: string) => "before" | "after" | undefined
}

/** One whole OpenRho with a home, data and database of its own. */
const engine = Effect.fnUntraced(function* (
  name: string,
  options: { server?: boolean; wire?: Wire; account?: Context.Service.Shape<typeof KeepRunning.Account> } = {},
) {
  const tmp = yield* tmpdirScoped(`openrho-keep-running-${name}-`)
  const root = yield* Effect.promise(() => fs.realpath(tmp.path))
  const dirs = { home: path.join(root, "home"), data: path.join(root, "data"), config: path.join(root, "config") }
  yield* Effect.promise(() => Promise.all(Object.values(dirs).map((dir) => fs.mkdir(dir, { recursive: true }))))
  if (options.server)
    yield* Effect.promise(() =>
      fs.writeFile(
        path.join(dirs.data, "machine-provisioned.json"),
        JSON.stringify({ url: "https://api.example.test", id: SERVER.id, token: `rho_mch_${"a".repeat(43)}` }),
        { mode: 0o600 },
      ),
    )
  const line = async (call: ComputerCall) => {
    const wire = options.wire!
    const pathname = call.path.split("?")[0]!
    // The same gate as in the window's door and at the relay.
    if (!remoteRouteAllowed(call.method, pathname)) return Response.json({ error: "machine_scope" }, { status: 403 })
    if (wire.down) throw new Error("The server cannot be reached")
    const cut = wire.cut?.(pathname)
    if (cut === "before") throw new Error("cut")
    wire.calls.push(`${call.method} ${pathname}`)
    const body = call.body ? await new Response(call.body).arrayBuffer() : undefined
    // The server's own door to the relay (rho/remote.ts) stands in between, as it does in life.
    const door = remoteHandler(
      (route, init = {}) => {
        const headers = new Headers(init.headers)
        headers.set("authorization", basic)
        const to = wire.others?.[call.id] ?? wire.handler!
        return to(new Request(`http://server.local${route}`, { ...init, headers }))
      },
      async () => new Response("", { status: 404 }),
    )
    const answer = await door(
      new Request(`http://computer.relay${call.path}`, { method: call.method, headers: call.headers, body }),
    )
    if (cut === "after") throw new Error("cut")
    return answer
  }
  const build = ServerFetch.makeWithContext(
    {
      password,
      database: { path: path.join(root, "rho.db") },
      config: { directory: dirs.config },
      fs: { filewatcher: false },
      models: { fetch: false },
    },
    { overrides: [Global.node.replace(Global.layerWith(dirs))] },
  ).pipe(
    Effect.provideService(KeepRunning.Line, line),
    Effect.provideService(
      KeepRunning.Account,
      options.account ?? { computers: async () => null, servers: async () => null },
    ),
  )
  type Booted = Effect.Success<typeof build> &
    typeof dirs & { readonly stop: Effect.Effect<void>; readonly again: Effect.Effect<Booted, never, Scope.Scope> }
  /** Until it is stopped or the test ends; again, on the same disk. */
  const boot: Effect.Effect<Booted, never, Scope.Scope> = Effect.gen(function* () {
    const scope = yield* Effect.acquireRelease(Scope.make(), (scope) => Scope.close(scope, Exit.void))
    const built = yield* build.pipe(Scope.provide(scope), Effect.orDie)
    return { ...dirs, ...built, stop: Scope.close(scope, Exit.void), again: boot }
  })
  return yield* boot
})

const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", ["-c", "user.name=Ann", "-c", "user.email=ann@example.com", ...args], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim()

const message = (text: string): SessionMessage.Info => ({
  id: SessionMessage.ID.create(),
  type: "user",
  text,
  time: { created: DateTime.nowUnsafe() },
})
const texts = (messages: readonly SessionMessage.Info[]) =>
  messages.map((item) => ("text" in item ? String(item.text) : item.type))

type Engine = Effect.Success<ReturnType<typeof engine>>
const on = <A, E>(it: Pick<Engine, "context">, effect: Effect.Effect<A, E, never>) =>
  Effect.provideContext(effect, it.context as Context.Context<never>) as Effect.Effect<A, E>
const within = <A, E, R>(it: Pick<Engine, "context">, effect: Effect.Effect<A, E, R>) =>
  on(it, effect as Effect.Effect<A, E, never>)

/** A real chat with a helper, files under Git and a timer. */
const chat = Effect.fnUntraced(function* (home: Engine) {
  const folder = path.join(home.home, "shop")
  yield* Effect.promise(() => fs.mkdir(path.join(folder, "notes"), { recursive: true }))
  git(folder, "init", "-q", "-b", "main")
  yield* Effect.promise(() => fs.writeFile(path.join(folder, "prices.csv"), "tea,3\n"))
  yield* Effect.promise(() => fs.writeFile(path.join(folder, "AGENTS.md"), "Answer in one line.\n"))
  git(folder, "add", "-A")
  git(folder, "commit", "-qm", "prices")
  yield* Effect.promise(() => fs.writeFile(path.join(folder, "notes/today.md"), "not committed\n"))
  yield* Effect.promise(() => fs.writeFile(path.join(folder, ".env"), "PAY_KEY=sk_live_1234567890abcdef\n"))
  const location = Location.Ref.make({ directory: AbsolutePath.make(folder) })
  const ids = yield* within(
    home,
    Effect.gen(function* () {
      const sessions = yield* Session.Service
      const transfer = yield* SessionTransfer.Service
      const template = yield* sessions.create({ location, title: "Prices" })
      const make = Effect.fnUntraced(function* (title: string, parentID?: Session.ID) {
        const info = { ...template, id: Session.ID.create(), title, parentID }
        yield* transfer.import({ data: { info, messages: [message(`${title}: hello`)] }, location })
        return info.id
      })
      const top = yield* make("Prices")
      const helper = yield* make("Look", top)
      yield* sessions.remove(template.id)
      yield* sessions.setPermissions({
        sessionID: top,
        permissions: [
          { action: "shell", resource: "*", effect: "allow" },
          { action: "edit", resource: "prices.csv", effect: "deny" },
        ],
      })
      return { top, helper }
    }),
  )
  const now = Date.now()
  yield* within(
    home,
    Effect.gen(function* () {
      const { db } = yield* Database.Service
      const project = (yield* (yield* Session.Service).get(ids.top)).projectID
      yield* db.insert(AutomationTable).values({
        id: Automation.ID.make("aut_morning"),
        project_id: project,
        session_id: ids.top,
        directory: folder,
        name: "Every morning",
        trigger: { type: "cron", cron: "0 7 * * *" },
        tz: "America/Los_Angeles",
        action: { type: "prompt", prompt: "Look at the prices", to: { session: ids.top } },
        status: "active",
        next_due_at: now + 3_600_000,
        time_created: now,
        time_updated: now,
      })
    }),
  )
  return { ...ids, folder }
})

const call = (it: { handler: Handler }, method: string, route: string, body?: unknown, auth = true) =>
  Effect.promise(async () => {
    const response = await it.handler(
      new Request(`http://openrho.local${route}`, {
        method,
        headers: { ...(auth && { authorization: basic }), "content-type": "application/json" },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      }),
    )
    const text = await response.text()
    return { status: response.status, body: text ? JSON.parse(text) : undefined }
  })
const WINDOW = "/api/experimental/rhobear/keep-running"

const settled = (it: { handler: Handler }, sessionID: string, step: string) =>
  Effect.gen(function* () {
    for (let turn = 0; turn < 1500; turn++) {
      const { body } = yield* call(it, "GET", WINDOW)
      const now = body.find((item: { sessionID: string }) => item.sessionID === sessionID)
      if (now?.stopped && !now.want) throw new Error(`stopped: ${JSON.stringify(now)}`)
      if (now?.step === step && !now.want) return now
      yield* Effect.promise(() => Bun.sleep(100))
    }
    throw new Error("It never got there: " + JSON.stringify((yield* call(it, "GET", WINDOW)).body))
  })
const timer = (it: Engine) =>
  within(
    it,
    Effect.gen(function* () {
      const { db } = yield* Database.Service
      return yield* db.select().from(AutomationTable).all().pipe(Effect.orDie)
    }),
  )
const said = (it: Engine, sessionID: Session.ID) =>
  within(
    it,
    Effect.gen(function* () {
      return texts(yield* (yield* Session.Service).messages({ sessionID, order: "asc" }))
    }),
  )
/** What the night brings: an answer, a file, a commit and a helper's words, without a model. */
const night = Effect.fnUntraced(function* (server: Engine, sessionID: Session.ID, folder: string) {
  yield* Effect.promise(() => fs.writeFile(path.join(folder, "prices.csv"), "tea,4\n"))
  git(folder, "commit", "-qam", "new prices")
  yield* Effect.promise(() => fs.writeFile(path.join(folder, "report.md"), "tea is dearer\n"))
  yield* within(
    server,
    Effect.gen(function* () {
      const transfer = yield* SessionTransfer.Service
      const data = yield* transfer.export({ sessionID })
      yield* transfer.append({ data: { ...data, messages: [...data.messages, message("in the night")] } })
    }),
  )
})

it.live(
  "a chat with files, a helper and a timer goes to a server, works there and comes back whole",
  () =>
    Effect.gen(function* () {
      const wire: Wire = { calls: [] }
      const server = yield* engine("server", { server: true })
      wire.handler = server.handler
      const home = yield* engine("home", { wire })
      const { top, helper, folder } = yield* chat(home)

      const looked = yield* call(home, "GET", `${WINDOW}/${top}`)
      expect(looked.body).toMatchObject({ folder, files: 3, keys: [".env"], helpers: 1, busy: [] })
      expect(looked.body.timers).toEqual([{ name: "Every morning", command: false }])

      expect((yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })).status).toBe(200)
      expect(yield* settled(home, top, "there")).toMatchObject({ machine: SERVER })

      // There: everything, standing in the server's own folder, and the timer runs only there.
      const there = path.join(server.home, "workspace", "shop")
      expect(yield* Effect.promise(() => fs.readFile(path.join(there, "notes/today.md"), "utf8"))).toBe(
        "not committed\n",
      )
      expect(yield* Effect.promise(() => fs.readFile(path.join(there, "AGENTS.md"), "utf8"))).toContain("one line")
      expect(yield* Effect.promise(() => fs.readdir(there))).not.toContain(".env")
      const arrived = yield* within(
        server,
        Effect.flatMap(Session.Service, (all) => all.get(top)),
      )
      expect(arrived.location.directory).toBe(AbsolutePath.make(there))
      expect(arrived.permissions).toEqual([{ action: "edit", resource: "prices.csv", effect: "deny" }])
      expect(yield* said(server, helper)).toEqual(["Look: hello"])
      expect((yield* said(server, top))[1]).toContain(there)
      expect(yield* timer(server)).toMatchObject([
        { status: "active", directory: there, away: null, tz: "America/Los_Angeles" },
      ])
      expect(yield* timer(home)).toMatchObject([{ status: "paused" }])
      const closed = yield* within(
        home,
        Effect.flatMap(Session.Service, (all) => all.prompt({ sessionID: top, text: "still here?" })).pipe(Effect.flip),
      )
      expect(closed.message).toContain("My server")

      yield* night(server, top, there)
      yield* call(home, "POST", `${WINDOW}/${top}/back`)
      const state = yield* settled(home, top, "home")
      expect(state.brought).toMatchObject({ beside: [], refused: [], branch: "main" })

      expect(yield* Effect.promise(() => fs.readFile(path.join(folder, "prices.csv"), "utf8"))).toBe("tea,4\n")
      expect(yield* Effect.promise(() => fs.readFile(path.join(folder, "report.md"), "utf8"))).toContain("dearer")
      expect(yield* Effect.promise(() => fs.readFile(path.join(folder, ".env"), "utf8"))).toContain("sk_live")
      expect(git(folder, "log", "--format=%s")).toBe("new prices\nprices")
      const words = yield* said(home, top)
      expect(words[0]).toBe("Prices: hello")
      expect(words).toContain("in the night")
      expect(words.at(-1)).toContain(folder)
      expect(yield* timer(home)).toMatchObject([{ status: "active", directory: folder, away: null }])
      expect(yield* timer(server)).toMatchObject([{ status: "paused" }])
      const again = yield* within(
        home,
        Effect.flatMap(Session.Service, (all) => all.get(top)),
      )
      expect(again.permissions).toHaveLength(2)

      // Nothing of the move is left behind but what it replaced here.
      const left = yield* Effect.promise(() => fs.readdir(path.join(home.data, "keep-running", "away", top)))
      expect(left).toContain("kept-1")
      for (const name of ["out", "in", "last", "last.json"]) expect(left).not.toContain(name)
      expect(git(folder, "for-each-ref", "refs/openrho")).toBe("")

      // And once more, with what is new since and the file with keys the person named.
      yield* Effect.promise(() => fs.writeFile(path.join(folder, "more.md"), "more\n"))
      yield* call(home, "POST", `${WINDOW}/${top}/go-with-keys`, { machine: SERVER, keys: [".env"] })
      yield* settled(home, top, "there")
      expect(yield* Effect.promise(() => fs.readFile(path.join(there, ".env"), "utf8"))).toContain("sk_live")
      expect(yield* Effect.promise(() => fs.readFile(path.join(there, "more.md"), "utf8"))).toBe("more\n")
      expect(yield* said(server, top)).toContain("in the night")
      expect(yield* timer(server)).toMatchObject([{ status: "active", away: null }])
      // Nothing of the server's own ever called out: the only line is home's.
      expect(wire.calls.every((item) => item.includes(KeepRunning.ROUTE))).toBe(true)
    }),
  LONG,
)

it.live(
  "every call on the line may be lost once, on the way or on the way back",
  () =>
    Effect.gen(function* () {
      const seen = new Map<string, number>()
      const wire: Wire = {
        calls: [],
        cut: (route) => {
          const count = (seen.get(route) ?? 0) + 1
          seen.set(route, count)
          return count === 1 ? "before" : count === 2 ? "after" : undefined
        },
      }
      const server = yield* engine("server", { server: true })
      wire.handler = server.handler
      const home = yield* engine("home", { wire })
      const { top, folder } = yield* chat(home)
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      yield* night(server, top, path.join(server.home, "workspace", "shop"))
      yield* call(home, "POST", `${WINDOW}/${top}/back`)
      yield* settled(home, top, "home")
      expect((yield* said(home, top)).filter((text) => text === "in the night")).toHaveLength(1)
      expect(git(folder, "log", "--format=%s")).toBe("new prices\nprices")
      expect(yield* timer(home)).toMatchObject([{ status: "active" }])
      expect(yield* timer(server)).toMatchObject([{ status: "paused" }])
    }),
  LONG * 2,
)

it.live(
  "a computer that is not a server takes nothing in, whatever comes through",
  () =>
    Effect.gen(function* () {
      const home = yield* engine("home")
      for (const step of ["hello", "offer", "check", "go", "giveUp", "back", "done"]) {
        const answer = yield* call(home, "POST", `${KeepRunning.ROUTE}/${step}`, {
          move: `mov_${"a".repeat(32)}`,
          round: 1,
        })
        expect(answer).toEqual({ status: 403, body: { error: "not_a_server" } })
      }
      for (const method of ["GET", "PUT"])
        expect(
          (yield* call(
            home,
            method,
            `${KeepRunning.ROUTE}/mov_${"a".repeat(32)}/piece/${"b".repeat(64)}`,
            method === "PUT" ? "x" : undefined,
          )).status,
        ).toBe(403)
      expect(yield* Effect.promise(() => fs.readdir(home.data))).not.toContain("keep-running")
      expect((yield* call(home, "POST", `${KeepRunning.ROUTE}/hello`, {}, false)).status).toBe(401)
      // The window's side is not for other computers and phones.
      for (const route of ["", "/ses_a", "/ses_a/go", "/ses_a/back", "/ses_a/give-up", "/ses_a/run-here"])
        for (const method of ["GET", "POST"]) expect(remoteRouteAllowed(method, WINDOW + route)).toBe(false)
      expect((yield* call(home, "POST", `${WINDOW}/..%2f..%2fx/back`)).status).toBe(400)
    }),
  LONG,
)

it.live(
  "either computer may stop in the middle: after its restart the move goes on by itself, and runs in one place",
  () =>
    Effect.gen(function* () {
      const wire: Wire = { calls: [] }
      const server = yield* engine("server", { server: true })
      wire.handler = server.handler
      const home = yield* engine("home", { wire })
      const { top } = yield* chat(home)
      const waitFor = (step: string) =>
        Effect.promise(async () => {
          for (let turn = 0; turn < 400; turn++) {
            const file = path.join(home.data, "keep-running/away", top, "journal.json")
            const text = await fs.readFile(file, "utf8").catch(() => "{}")
            if (JSON.parse(text).step === step) return
            await Bun.sleep(25)
          }
          throw new Error(`never ${step}`)
        })

      // Written down as handed over, and then the word "go" never arrives.
      wire.cut = (route) => (route.endsWith("/go") ? "before" : undefined)
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* waitFor("handed")
      yield* home.stop
      yield* server.stop
      const server2 = yield* server.again
      wire.handler = server2.handler
      expect(yield* timer(server2)).toMatchObject([{ status: "paused" }])
      const home2 = yield* home.again
      // Nobody runs it, and home does not take it back on its own.
      expect(yield* timer(home2)).toMatchObject([{ status: "paused" }])
      wire.cut = undefined
      yield* settled(home2, top, "there")
      expect(yield* timer(server2)).toMatchObject([{ status: "active", away: null }])
      expect(yield* timer(home2)).toMatchObject([{ status: "paused" }])

      // The server restarts in the night: it goes on there.
      yield* server2.stop
      const server3 = yield* server2.again
      wire.handler = server3.handler
      expect(yield* timer(server3)).toMatchObject([{ status: "active", away: null }])

      // And on the way back the computer goes off while the work is being fetched.
      wire.cut = (route) => (route.includes("/piece/") ? "after" : undefined)
      yield* call(home2, "POST", `${WINDOW}/${top}/back`)
      yield* waitFor("returning")
      yield* home2.stop
      wire.cut = undefined
      const home3 = yield* home2.again
      yield* settled(home3, top, "home")
      expect(yield* timer(home3)).toMatchObject([{ status: "active", away: null }])
      expect(yield* timer(server3)).toMatchObject([{ status: "paused" }])
    }),
  LONG,
)

it.live(
  "a server that is gone: the chat goes on at home with all that was fetched, and a server that was not gone lets go",
  () =>
    Effect.gen(function* () {
      const wire: Wire = { calls: [] }
      const server = yield* engine("server", { server: true })
      wire.handler = server.handler
      const home = yield* engine("home", { wire })
      const { top, folder } = yield* chat(home)
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      yield* night(server, top, path.join(server.home, "workspace", "shop"))
      const copied = yield* call(home, "POST", `${WINDOW}/${top}/copy`)
      expect(copied.body.copied).toBeGreaterThan(0)
      // Nothing new: no piece travels again. And at home it still stands still.
      const pieces = () => wire.calls.filter((item) => item.startsWith("GET")).length
      const before = pieces()
      expect(before).toBeGreaterThan(0)
      yield* call(home, "POST", `${WINDOW}/${top}/copy`)
      expect(pieces()).toBe(before)
      expect(yield* said(home, top)).toEqual(["Prices: hello"])
      expect(yield* timer(home)).toMatchObject([{ status: "paused" }])

      wire.down = true
      expect((yield* call(home, "POST", `${WINDOW}/${top}/copy`)).status).toBe(409)
      const state = yield* call(home, "POST", `${WINDOW}/${top}/run-here`)
      expect(state.body).toMatchObject({ step: "home" })
      expect(yield* said(home, top)).toContain("in the night")
      expect(yield* Effect.promise(() => fs.readFile(path.join(folder, "report.md"), "utf8"))).toContain("dearer")
      expect(git(folder, "log", "--format=%s")).toBe("new prices\nprices")
      expect(yield* timer(home)).toMatchObject([{ status: "active", away: null }])

      // It was only out of reach, and is told by itself, within moments: never two running timers for long.
      yield* Effect.promise(() => Bun.sleep(1_000))
      expect(yield* timer(server)).toMatchObject([{ status: "active" }])
      wire.down = false
      for (let turn = 0; turn < 300 && (yield* timer(server))[0]?.status !== "paused"; turn++)
        yield* Effect.promise(() => Bun.sleep(50))
      expect(yield* timer(server)).toMatchObject([{ status: "paused" }])
      expect(yield* timer(home)).toMatchObject([{ status: "active" }])
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      expect(yield* timer(server)).toMatchObject([{ status: "active", away: null }])
    }),
  LONG,
)

it.live(
  "brought back, then run here while the server is down: it is told by itself when it is back",
  () =>
    Effect.gen(function* () {
      const wire: Wire = { calls: [] }
      const server = yield* engine("server", { server: true })
      wire.handler = server.handler
      const home = yield* engine("home", { wire })
      const { top } = yield* chat(home)
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      yield* Effect.promise(() => Bun.sleep(1_000))
      wire.down = true
      yield* call(home, "POST", `${WINDOW}/${top}/back`)
      yield* Effect.promise(() => Bun.sleep(2_000))
      expect((yield* call(home, "POST", `${WINDOW}/${top}/run-here`)).body).toMatchObject({ step: "home" })
      yield* Effect.promise(() => Bun.sleep(1_000))
      expect(yield* timer(server)).toMatchObject([{ status: "active" }])
      wire.down = false
      for (let turn = 0; turn < 500 && (yield* timer(server))[0]?.status !== "paused"; turn++)
        yield* Effect.promise(() => Bun.sleep(50))
      expect(yield* timer(server)).toMatchObject([{ status: "paused" }])
      expect(yield* timer(home)).toMatchObject([{ status: "active", away: null }])
    }),
  LONG,
)

it.live(
  "a chat taken back from a server out of reach goes to another one, and the first lets go when it is back",
  () =>
    Effect.gen(function* () {
      const wire: Wire = { calls: [] }
      const first = yield* engine("first", { server: true })
      const second = yield* engine("second", { server: true })
      const gone: Handler = async () => {
        throw new Error("The server cannot be reached")
      }
      wire.others = { [SERVER.id]: first.handler, [SECOND.id]: second.handler }
      const home = yield* engine("home", { wire })
      const { top } = yield* chat(home)
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")

      wire.others[SERVER.id] = gone
      yield* call(home, "POST", `${WINDOW}/${top}/run-here`)
      yield* settled(home, top, "home")
      // The first is not waited for.
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SECOND })
      yield* settled(home, top, "there")
      expect(yield* timer(second)).toMatchObject([{ status: "active", away: null }])

      wire.others[SERVER.id] = first.handler
      // What it does by itself every few minutes, and after a restart.
      yield* call(home, "POST", `${WINDOW}/${top}/copy`)
      expect(yield* timer(first)).toMatchObject([{ status: "paused" }])
      expect(yield* timer(second)).toMatchObject([{ status: "active", away: null }])
      expect(yield* timer(home)).toMatchObject([{ status: "paused" }])
    }),
  LONG,
)

it.live(
  "names the servers a chat can go to, and never a computer of the person's own",
  () =>
    Effect.gen(function* () {
      const wire: Wire = { calls: [] }
      const server = yield* engine("server", { server: true })
      const pc = yield* engine("pc")
      const OFF = "44444444-4444-4444-8444-444444444444"
      wire.others = { [SERVER.id]: server.handler, [SECOND.id]: pc.handler }
      const account = {
        computers: async () => ({
          computers: [
            { id: SERVER.id, name: "rhobear-own-space-0a1b2c3d", online: true },
            { id: SECOND.id, name: "Kitchen PC", online: true },
            { id: OFF, name: "rhobear-own-space-ffffffff", online: false },
            { id: "55555555-5555-4555-8555-555555555555", name: "Old laptop", online: false },
          ],
        }),
        servers: async () => ({
          servers: [
            { id: "0a1b2c3d-0000-4000-8000-000000000000", name: "Shop server", endsAt: "2027-01-04T00:00:00Z" },
            { id: "ffffffff-0000-4000-8000-000000000000" },
          ],
        }),
      }
      const home = yield* engine("home", { wire, account })
      expect((yield* call(home, "GET", `${WINDOW}/servers`)).body).toEqual([
        { id: SERVER.id, name: "Shop server", state: "ready", endsAt: "2027-01-04T00:00:00Z" },
        { id: OFF, name: "rhobear-own-space-ffffffff", state: "offline" },
      ])
    }),
  LONG,
)

it.live(
  "a move that cannot be packed lets the chat go again at once, and says why",
  () =>
    Effect.gen(function* () {
      const wire: Wire = { calls: [] }
      const server = yield* engine("server", { server: true })
      wire.handler = server.handler
      const home = yield* engine("home", { wire })
      const { top } = yield* chat(home)
      yield* within(
        home,
        Effect.gen(function* () {
          const { db } = yield* Database.Service
          yield* db.update(AutomationTable).set({ trigger: { type: "cron" } as never })
        }),
      )
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      const state = Effect.map(call(home, "GET", WINDOW), ({ body }) => body[0])
      for (let turn = 0; turn < 200 && !(yield* state).stopped; turn++) yield* Effect.promise(() => Bun.sleep(50))
      expect(yield* state).toMatchObject({ step: "home", stopped: true })
      expect((yield* state).error).toContain("cannot travel")
      expect(yield* timer(home)).toMatchObject([{ status: "active", away: null }])
    }),
  LONG,
)

it.live(
  "given up while the server cannot be reached, the chat and its timer go on at home",
  () =>
    Effect.gen(function* () {
      const wire: Wire = { calls: [], cut: (route) => (route.includes("/piece/") ? "before" : undefined) }
      const server = yield* engine("server", { server: true })
      wire.handler = server.handler
      const home = yield* engine("home", { wire })
      const { top } = yield* chat(home)
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      for (let turn = 0; turn < 100 && wire.calls.length < 2; turn++) yield* Effect.promise(() => Bun.sleep(50))
      wire.down = true
      const state = yield* call(home, "POST", `${WINDOW}/${top}/give-up`)
      expect(state.body).toMatchObject({ step: "home" })
      expect(yield* timer(home)).toMatchObject([{ status: "active", away: null }])
      expect(yield* timer(server)).toEqual([])
    }),
  LONG,
)

it.live(
  "a chat undone at the server comes home as it stands there, with a copy of what was here",
  () =>
    Effect.gen(function* () {
      const wire: Wire = { calls: [] }
      const server = yield* engine("server", { server: true })
      wire.handler = server.handler
      const home = yield* engine("home", { wire })
      const { top } = yield* chat(home)
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      yield* within(
        server,
        Effect.gen(function* () {
          const session = yield* Session.Service
          const [first] = yield* session.messages({ sessionID: top, order: "asc" })
          yield* session.revert.stage({ sessionID: top, messageID: first!.id, files: false })
          yield* session.revert.commit(top)
          const transfer = yield* SessionTransfer.Service
          const { info } = yield* transfer.export({ sessionID: top })
          yield* transfer.append({ data: { info, messages: [message("said anew")] } })
        }),
      )
      yield* call(home, "POST", `${WINDOW}/${top}/back`)
      yield* settled(home, top, "home")
      expect((yield* said(home, top)).slice(0, -1)).toEqual(["said anew"])
      const kept = path.join(home.data, "keep-running", "away", top, "chats-1.json")
      expect(yield* Effect.promise(() => fs.readFile(kept, "utf8"))).toContain("Prices: hello")
    }),
  LONG,
)

it.live(
  "Run It Here always leaves a way out, and a chat that cannot come home leaves the folder alone",
  () =>
    Effect.gen(function* () {
      const wire: Wire = { calls: [] }
      const server = yield* engine("server", { server: true })
      wire.handler = server.handler
      const home = yield* engine("home", { wire })
      const { top, folder } = yield* chat(home)
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      yield* night(server, top, path.join(server.home, "workspace", "shop"))
      yield* call(home, "POST", `${WINDOW}/${top}/copy`)
      // One of its messages stands in another chat here meanwhile.
      const words = yield* within(
        server,
        Effect.flatMap(Session.Service, (all) => all.messages({ sessionID: top, order: "asc" })),
      )
      yield* within(
        home,
        Effect.gen(function* () {
          const transfer = yield* SessionTransfer.Service
          const { info } = yield* transfer.export({ sessionID: top })
          yield* transfer.import({
            data: { info: { ...info, id: Session.ID.create() }, messages: [words.at(-1)!] },
            location: info.location,
          })
        }),
      )
      yield* call(home, "POST", `${WINDOW}/${top}/back`)
      const state = Effect.map(call(home, "GET", WINDOW), ({ body }) => body[0])
      for (let turn = 0; turn < 400 && !(yield* state).stopped; turn++) yield* Effect.promise(() => Bun.sleep(50))
      expect(yield* state).toMatchObject({ step: "returning", stopped: true })
      expect(yield* Effect.promise(() => fs.readFile(path.join(folder, "prices.csv"), "utf8"))).toBe("tea,3\n")

      const here = yield* call(home, "POST", `${WINDOW}/${top}/run-here`)
      expect(here.body).toMatchObject({ step: "home", brought: { lost: expect.any(String) } })
      // The night's work in the folder comes all the same.
      expect(yield* Effect.promise(() => fs.readFile(path.join(folder, "report.md"), "utf8"))).toContain("dearer")
      expect(yield* said(home, top)).toEqual(["Prices: hello"])
      expect(yield* timer(home)).toMatchObject([{ status: "active", away: null }])
    }),
  LONG,
)

it.live(
  "a server without Git says so before anything is held",
  () =>
    Effect.gen(function* () {
      const wire: Wire = { calls: [] }
      const server = yield* engine("server", { server: true })
      wire.handler = async (request) =>
        request.url.endsWith("/hello") ? Response.json({ format: 1, git: false }) : server.handler(request)
      const home = yield* engine("home", { wire })
      const { top } = yield* chat(home)
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      const state = Effect.map(call(home, "GET", WINDOW), ({ body }) => body[0])
      for (let turn = 0; turn < 200 && !(yield* state).stopped; turn++) yield* Effect.promise(() => Bun.sleep(50))
      expect(yield* state).toMatchObject({ step: "home", stopped: true })
      expect((yield* state).error).toContain("no Git")
      expect(yield* timer(home)).toMatchObject([{ status: "active", away: null }])
    }),
  LONG,
)

/** A server and a home with a chat that has not left yet. */
const there = Effect.gen(function* () {
  const wire: Wire = { calls: [] }
  const server = yield* engine("server", { server: true })
  wire.handler = server.handler
  const home = yield* engine("home", { wire })
  const ids = yield* chat(home)
  return { wire, server, home, ...ids }
})
/** Until it is home and nothing is asked for any more, or the time is up. */
const watch = (home: Engine, seconds: number) =>
  Effect.gen(function* () {
    let now: any
    for (let turn = 0; turn < seconds * 10; turn++) {
      now = (yield* call(home, "GET", WINDOW)).body[0]
      if (now.step === "home" && !now.want) return now
      yield* Effect.promise(() => Bun.sleep(100))
    }
    return now
  })

it.live(
  "another model picked at home while the chat is away: it still comes back",
  () =>
    Effect.gen(function* () {
      const { home, top } = yield* there
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      yield* call(home, "POST", `/api/session/${top}/model`, {
        model: { id: "other", providerID: "test" },
      })
      yield* call(home, "POST", `${WINDOW}/${top}/copy`)
      yield* call(home, "POST", `${WINDOW}/${top}/back`)
      const now = yield* watch(home, 12)
      expect(now.step).toBe("home")
    }),
  LONG,
)

it.live(
  "a message undone on the server: the chat still comes back",
  () =>
    Effect.gen(function* () {
      const { home, server, top } = yield* there
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      const list = yield* within(
        server,
        Effect.flatMap(Session.Service, (all) => all.messages({ sessionID: top, order: "asc" })),
      )
      yield* call(server, "POST", `/api/session/${top}/revert/stage`, { messageID: list[0]!.id })
      yield* call(server, "POST", `/api/session/${top}/revert/commit`)
      yield* call(home, "POST", `${WINDOW}/${top}/copy`)
      yield* call(home, "POST", `${WINDOW}/${top}/back`)
      const now = yield* watch(home, 12)
      expect(now.step).toBe("home")
    }),
  LONG,
)

it.live(
  "given up during a slow upload: it does not go anyway",
  () =>
    Effect.gen(function* () {
      const { home, server, wire, top } = yield* there
      const plain = wire.handler!
      let asked: () => void
      const uploading = new Promise<void>((resolve) => (asked = resolve))
      wire.handler = async (request) => {
        if (request.method === "PUT") {
          asked()
          await Bun.sleep(3_000)
        }
        return plain(request)
      }
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* Effect.promise(() => uploading)
      const state = yield* call(home, "POST", `${WINDOW}/${top}/give-up`)
      expect(state.body.step).toBe("home")
      yield* Effect.promise(() => Bun.sleep(4_000))
      expect(yield* timer(server)).toEqual([])
      expect(yield* timer(home)).toMatchObject([{ status: "active", away: null }])
    }),
  LONG,
)

it.live(
  "back pressed while it is still on its way: the chat does not stand still for good",
  () =>
    Effect.gen(function* () {
      const { home, wire, top } = yield* there
      wire.cut = (route) => (route.endsWith("/offer") ? "before" : undefined)
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* Effect.promise(() => Bun.sleep(2_500))
      yield* call(home, "POST", `${WINDOW}/${top}/back`)
      wire.cut = undefined
      const now = yield* watch(home, 12)
      expect(now.step === "home" || now.step === "there").toBe(true)
    }),
  LONG,
)

it.live(
  "run here pressed before it was handed over: the same server can be used again",
  () =>
    Effect.gen(function* () {
      const { home, wire, top } = yield* there
      wire.cut = (route) => (route.includes("/piece/") ? "before" : undefined)
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* Effect.promise(() => Bun.sleep(2_500))
      yield* call(home, "POST", `${WINDOW}/${top}/run-here`)
      wire.cut = undefined
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* Effect.promise(() => Bun.sleep(12_000))
      const now = (yield* call(home, "GET", WINDOW)).body[0]
      expect(now.step).toBe("there")
    }),
  LONG,
)

it.live(
  "the chat is deleted at home while it is away: its timer does not go on at the server unseen",
  () =>
    Effect.gen(function* () {
      const { home, server, top } = yield* there
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      const gone = yield* call(home, "DELETE", `/api/session/${top}`)
      yield* Effect.promise(() => Bun.sleep(3_000))
      const status = (yield* timer(server)).map((t) => t.status)
      expect(gone.status >= 400 || status[0] !== "active").toBe(true)
    }),
  LONG,
)

it.live(
  "a command the person started in the chat is waited for, and it comes back whole",
  () =>
    Effect.gen(function* () {
      const { home, server, top } = yield* there
      const ran = Effect.flatMap(Session.Service, (all) => all.shell({ sessionID: top, command: "sleep 4; echo done" }))
      yield* within(home, ran).pipe(Effect.forkScoped)
      const busy = Effect.map(call(home, "GET", `${WINDOW}/${top}`), ({ body }) => body.busy)
      for (let turn = 0; turn < 200 && (yield* busy).length === 0; turn++) yield* Effect.promise(() => Bun.sleep(50))
      expect(yield* busy).toEqual(["background"])
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      const came = yield* within(
        server,
        Effect.flatMap(Session.Service, (all) => all.messages({ sessionID: top })),
      )
      expect(came.map((message) => message.type)).toContain("shell")
      yield* call(home, "POST", `${WINDOW}/${top}/back`)
      const now = yield* watch(home, 12)
      expect(now.step).toBe("home")
    }),
  LONG,
)

it.live(
  "a chat in a second worktree: that worktree goes, not the main one",
  () =>
    Effect.gen(function* () {
      const { home, server, folder } = yield* there
      const tree = path.join(home.home, "shop-feature")
      git(folder, "worktree", "add", "-q", "-b", "feature", tree)
      yield* Effect.promise(() => fs.writeFile(path.join(tree, "only-here.md"), "x\n"))
      const location = Location.Ref.make({ directory: AbsolutePath.make(tree) })
      const id = yield* within(
        home,
        Effect.map(
          Effect.flatMap(Session.Service, (all) => all.create({ location, title: "Feature" })),
          (s) => s.id,
        ),
      )
      const looked = yield* call(home, "GET", `${WINDOW}/${id}`)
      expect(looked.body.folder).toBe(tree)
      yield* call(home, "POST", `${WINDOW}/${id}/go`, { machine: SERVER })
      yield* settled(home, id, "there")
      yield* Effect.promise(() => fs.writeFile(path.join(server.home, "workspace/shop-feature/only-here.md"), "y\n"))
      yield* call(home, "POST", `${WINDOW}/${id}/back`)
      expect((yield* watch(home, 12)).step).toBe("home")
    }),
  LONG,
)

it.live(
  "a one-time timer that ended while the chat was held is not shown as active after it",
  () =>
    Effect.gen(function* () {
      const { home, top } = yield* there
      const states = yield* within(
        home,
        Effect.gen(function* () {
          const { db } = yield* Database.Service
          const timers = yield* Automation.Service
          yield* timers.hold([top], "mov_x")
          // What a run that was already under way writes when it ends: `settle` with evenIfPaused.
          yield* db.update(AutomationTable).set({ status: "done", next_due_at: null, run_count: 1 })
          yield* timers.release("mov_x")
          return yield* db.select().from(AutomationTable).all()
        }),
      )
      expect(states[0].status).toBe("done")
    }),
  LONG,
)

/** A chat that was on the server for a night and is home again. */
const returned = Effect.gen(function* () {
  const it = yield* there
  yield* call(it.home, "POST", `${WINDOW}/${it.top}/go`, { machine: SERVER })
  yield* settled(it.home, it.top, "there")
  yield* call(it.home, "POST", `${WINDOW}/${it.top}/back`)
  yield* settled(it.home, it.top, "home")
  return { ...it, copy: path.join(it.server.home, "workspace", "shop") }
})
const until = (done: () => Promise<boolean>) =>
  Effect.promise(async () => {
    for (let turn = 0; turn < 200 && !(await done()); turn++) await Bun.sleep(50)
    expect(await done()).toBe(true)
  })
const no = (file: string) =>
  fs.stat(file).then(
    () => false,
    () => true,
  )

it.live(
  "deleted at home after it came back, its old copy leaves the server with its folder and timers",
  () =>
    Effect.gen(function* () {
      const { home, server, wire, top, copy } = yield* returned
      wire.down = true
      expect((yield* call(home, "DELETE", `/api/session/${top}`)).status).toBeLessThan(300)
      const kept = path.join(home.data, "keep-running", "away", top)
      yield* until(() => no(path.join(kept, "meta.json")))
      expect((yield* call(home, "GET", WINDOW)).body).toEqual([])
      expect(yield* Effect.promise(() => no(copy))).toBe(false)

      // It is told when it can be reached again, here after a restart.
      wire.down = false
      yield* home.stop
      yield* home.again
      yield* until(() => no(copy))
      yield* until(() => no(kept))
      expect((yield* call(server, "GET", `/api/session/${top}`)).status).toBe(404)
      expect(yield* timer(server)).toEqual([])
    }),
  LONG,
)

it.live(
  "an old copy can be deleted on the server, and the chat at home goes there again",
  () =>
    Effect.gen(function* () {
      const { home, server, top, copy } = yield* returned
      expect((yield* call(server, "DELETE", `/api/session/${top}`)).status).toBeLessThan(300)
      yield* until(() => no(copy))
      expect(yield* said(home, top)).toContain("Prices: hello")
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      expect(yield* timer(server)).toMatchObject([{ status: "active", away: null }])
      // While it works there it is no old copy, but the chat itself: the person may delete it like any other.
      expect((yield* call(home, "DELETE", `/api/session/${top}`)).status).toBe(409)
    }),
  LONG,
)

it.live(
  "a folder another chat works in stays on the server",
  () =>
    Effect.gen(function* () {
      const { server, top, copy } = yield* returned
      const location = Location.Ref.make({ directory: AbsolutePath.make(path.join(copy, "sub")) })
      yield* Effect.promise(() => fs.mkdir(path.join(copy, "sub")))
      yield* within(
        server,
        Effect.flatMap(Session.Service, (all) => all.create({ location, title: "Another" })),
      )
      yield* call(server, "DELETE", `/api/session/${top}`)
      yield* until(() =>
        no(path.join(server.data, "keep-running", "here")).then(
          async (gone) => gone || (await fs.readdir(path.join(server.data, "keep-running", "here"))).length === 0,
        ),
      )
      expect(yield* Effect.promise(() => no(copy))).toBe(false)
    }),
  LONG,
)

it.live(
  "run here ends at home whatever stands in the way, and the night's work is put aside whole",
  () =>
    Effect.gen(function* () {
      const { home, server, wire, top, folder } = yield* there
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      const copy = path.join(server.home, "workspace", "shop")
      yield* Effect.promise(() => fs.writeFile(path.join(copy, "report.md"), "dearer\n"))
      git(copy, "add", "report.md")
      git(copy, "commit", "-qm", "report")

      // Git was cut in this folder once, and left its lock behind.
      const lock = path.join(folder, ".git", "index.lock")
      yield* Effect.promise(() => fs.writeFile(lock, ""))
      // The copy that is fetched every few minutes.
      yield* call(home, "POST", `${WINDOW}/${top}/copy`)
      wire.down = true
      yield* call(home, "POST", `${WINDOW}/${top}/run-here`)
      yield* settled(home, top, "home")
      const now = (yield* call(home, "GET", WINDOW)).body[0]
      expect(now.brought.lost).toContain("Another program uses Git")
      const aside = path.join(home.data, "keep-running", "away", top)
      const names = yield* Effect.promise(() => fs.readdir(aside, { recursive: true }))
      expect(names.some((name) => /^kept-\d+\/last\//.test(name))).toBe(true)
      expect(yield* timer(home)).toMatchObject([{ status: "active", away: null }])
      // The lock was not ours to take.
      expect(yield* Effect.promise(() => no(lock))).toBe(false)
    }),
  LONG,
)

it.live(
  "the folder was moved while the chat was away: it says so and waits, and the person has a way out",
  () =>
    Effect.gen(function* () {
      const { home, top, folder } = yield* there
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      yield* call(home, "POST", `${WINDOW}/${top}/copy`)
      yield* Effect.promise(() => fs.rename(folder, folder + "-moved"))
      yield* call(home, "POST", `${WINDOW}/${top}/back`)
      const now = Effect.map(call(home, "GET", WINDOW), ({ body }) => body[0])
      for (let turn = 0; turn < 200 && !(yield* now).stopped; turn++) yield* Effect.promise(() => Bun.sleep(50))
      expect(yield* now).toMatchObject({ step: "returning", stopped: true, error: expect.stringContaining(folder) })

      // Put back where it was, it comes home.
      yield* Effect.promise(() => fs.rename(folder + "-moved", folder))
      yield* call(home, "POST", `${WINDOW}/${top}/back`)
      expect((yield* settled(home, top, "home")).brought.lost).toBeUndefined()
    }),
  LONG,
)

it.live(
  "what was kept here of the chat stands beside the folder's files, with what was undone before it left",
  () =>
    Effect.gen(function* () {
      const { home, server, top, folder } = yield* there
      yield* Effect.promise(() => fs.writeFile(path.join(folder, "chats.json"), "HERS"))
      const undone = message("undone words")
      yield* within(
        home,
        Effect.gen(function* () {
          const transfer = yield* SessionTransfer.Service
          const data = yield* transfer.export({ sessionID: top })
          yield* transfer.append({ data: { ...data, messages: [...data.messages, undone] } })
        }),
      )
      yield* call(home, "POST", `/api/session/${top}/revert/stage`, { messageID: undone.id })
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      expect(yield* said(server, top)).not.toContain("undone words")
      yield* Effect.promise(() => fs.writeFile(path.join(server.home, "workspace", "shop", "chats.json"), "THEIRS"))
      yield* call(home, "POST", `${WINDOW}/${top}/back`)
      const { brought } = yield* settled(home, top, "home")
      expect(brought.replaced).toBe(1)
      const read = (...names: string[]) =>
        Effect.promise(() => fs.readFile(path.join(home.data, "keep-running", "away", top, ...names), "utf8"))
      expect(yield* read("kept-1", "chats.json")).toBe("HERS")
      expect(yield* read("chats-1.json")).toContain("undone words")
    }),
  LONG,
)

it.live(
  "give up when nobody knows whether the server heard the last word: it comes home when the line is back",
  () =>
    Effect.gen(function* () {
      const { home, server, wire, top } = yield* there
      wire.cut = (route) => {
        if (!route.endsWith("/go")) return undefined
        wire.down = true
        return "after"
      }
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* until(async () => wire.down === true)
      const now = yield* call(home, "POST", `${WINDOW}/${top}/give-up`)
      expect(now).toMatchObject({ status: 200, body: { step: "handed", want: "back" } })
      wire.cut = undefined
      wire.down = false
      yield* settled(home, top, "home")
      expect(yield* timer(home)).toMatchObject([{ status: "active", away: null }])
      expect(yield* timer(server)).toMatchObject([{ status: "paused" }])
    }),
  LONG,
)

it.live(
  "a timer of a chat that is away cannot be deleted here, and one switched on there waits for the person at home",
  () =>
    Effect.gen(function* () {
      const { home, server, top } = yield* there
      const id = Automation.ID.make("aut_morning")
      yield* within(
        home,
        Effect.flatMap(Automation.Service, (all) => all.pause(id)),
      )
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      const no = yield* call(home, "DELETE", `/api/experimental/automation/${id}`)
      expect(no).toMatchObject({ status: 400, body: { message: expect.stringContaining("another computer") } })
      yield* within(
        server,
        Effect.flatMap(Automation.Service, (all) => all.resume(id)),
      )
      expect(yield* timer(server)).toMatchObject([{ status: "active" }])
      yield* call(home, "POST", `${WINDOW}/${top}/back`)
      const { brought } = yield* settled(home, top, "home")
      expect(brought.paused).toEqual(["Every morning"])
      expect(yield* timer(home)).toMatchObject([{ status: "paused", away: null }])
    }),
  LONG,
)

/** The row of a chat as another version could have left it: it is there and cannot be read. Answers what puts it right. */
const unreadable = (it: { readonly data: string }, sessionID: string) => {
  const write = (revert: string | null) => {
    const raw = new Sqlite(path.join(it.data, "..", "rho.db"))
    raw.run("update session_v2 set revert = ? where id = ?", [revert, sessionID])
    raw.close()
  }
  write('{"broken":1}')
  return () => write(null)
}

it.live(
  "a chat that cannot be read for a moment is not a deleted one, at home and while it works on the server",
  () =>
    Effect.gen(function* () {
      const { home, server, wire, top } = yield* there
      const copy = path.join(server.home, "workspace", "shop")
      const kept = path.join(home.data, "keep-running", "away", top)
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      yield* home.stop
      const right = unreadable(home, top)
      const next = yield* home.again
      yield* Effect.promise(() => Bun.sleep(3_000))
      expect(yield* Effect.promise(() => no(path.join(kept, "meta.json")))).toBe(false)
      expect(yield* Effect.promise(() => no(copy))).toBe(false)
      expect((yield* call(server, "GET", `/api/session/${top}`)).status).toBe(200)
      expect(yield* timer(server)).toMatchObject([{ status: "active", away: null }])
      expect(wire.calls.filter((line) => line.endsWith("/forget"))).toEqual([])

      // Put right, it is the chat it was, and comes home.
      yield* next.stop
      right()
      const last = yield* next.again
      yield* call(last, "POST", `${WINDOW}/${top}/back`)
      yield* settled(last, top, "home")
      expect(yield* said(last, top)).toContain("Prices: hello")
    }),
  LONG,
)

it.live(
  "an old copy on the server that cannot be read for a moment keeps its folder and timers",
  () =>
    Effect.gen(function* () {
      const { server, wire, top, copy } = yield* returned
      wire.down = true
      yield* server.stop
      const right = unreadable(server, top)
      const next = yield* server.again
      yield* Effect.promise(() => Bun.sleep(3_000))
      expect(yield* Effect.promise(() => no(copy))).toBe(false)
      expect(yield* timer(next)).toHaveLength(1)
      yield* next.stop
      right()
      const last = yield* next.again
      expect((yield* call(last, "GET", `/api/session/${top}`)).status).toBe(200)
      // One that is really deleted still goes, with all of it.
      expect((yield* call(last, "DELETE", `/api/session/${top}`)).status).toBeLessThan(300)
      yield* until(() => no(copy))
    }),
  LONG,
)

/** The files of a database under another name, so that the engine starts on another one in the same folder. */
const swap = (it: { readonly data: string }, from: string, to: string) =>
  Effect.promise(async () => {
    const dir = path.join(it.data, "..")
    for (const end of ["", "-wal", "-shm"])
      await fs.rename(path.join(dir, from + end), path.join(dir, to + end)).catch(() => undefined)
  })
/** Another engine for a few seconds on the same folder with a database of its own, as every program on our SDK is. */
const passerBy = Effect.fnUntraced(function* (home: Engine) {
  yield* home.stop
  yield* swap(home, "rho.db", "mine.db")
  const other = yield* home.again
  yield* Effect.promise(() => Bun.sleep(4_000))
  yield* other.stop
  yield* swap(home, "rho.db", "other.db")
  yield* swap(home, "mine.db", "rho.db")
  return yield* home.again
})

it.live(
  "an engine on another database deletes no chat, here or on the server",
  () =>
    Effect.gen(function* () {
      const { home, server, top } = yield* there
      const copy = path.join(server.home, "workspace", "shop")
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      yield* Effect.promise(() => fs.writeFile(path.join(copy, "night.txt"), "made at night\n"))
      const back = yield* passerBy(home)
      expect(yield* Effect.promise(() => no(copy))).toBe(false)
      expect((yield* call(server, "GET", `/api/session/${top}`)).status).toBe(200)
      expect(yield* timer(server)).toMatchObject([{ status: "active", away: null }])
      yield* call(back, "POST", `${WINDOW}/${top}/back`)
      yield* settled(back, top, "home")
      expect(yield* Effect.promise(() => no(path.join(home.home, "shop", "night.txt")))).toBe(false)

      // At home again: what was put aside for the person stays, and so does the old copy.
      const kept = path.join(home.data, "keep-running", "away", top, "kept-1")
      expect(yield* Effect.promise(() => no(kept))).toBe(false)
      yield* passerBy(back)
      expect(yield* Effect.promise(() => no(kept))).toBe(false)
      expect(yield* Effect.promise(() => no(copy))).toBe(false)
    }),
  LONG,
)

it.live(
  "an engine on another database leaves a move under way alone",
  () =>
    Effect.gen(function* () {
      const { home, server, wire, top } = yield* there
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      // Asked back while the server was out of reach, and closed: that wish is on disk.
      wire.down = true
      yield* call(home, "POST", `${WINDOW}/${top}/back`)
      yield* home.stop
      yield* swap(home, "rho.db", "mine.db")
      wire.down = false
      wire.calls.length = 0
      const other = yield* home.again
      yield* Effect.promise(() => Bun.sleep(4_000))
      expect(wire.calls).toEqual([])
      expect(yield* timer(server)).toMatchObject([{ status: "active", away: null }])
      yield* other.stop
      yield* swap(home, "rho.db", "other.db")
      yield* swap(home, "mine.db", "rho.db")
      const back = yield* home.again
      yield* settled(back, top, "home")
      expect(yield* said(back, top)).toContain("Prices: hello")
    }),
  LONG,
)

it.live(
  "a chat deleted on a server that was given up: that server is not asked for ever, and can be used again",
  () =>
    Effect.gen(function* () {
      const { home, server, wire, top } = yield* there
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      wire.down = true
      yield* call(home, "POST", `${WINDOW}/${top}/run-here`)
      yield* settled(home, top, "home")
      expect((yield* call(server, "DELETE", `/api/session/${top}`)).status).toBeLessThan(300)
      wire.down = false
      yield* until(async () => {
        const left = await fs.readFile(path.join(home.data, "keep-running", "away", top, "left.json"), "utf8")
        return JSON.parse(left).length === 0
      })
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      expect((yield* call(server, "GET", `/api/session/${top}`)).status).toBe(200)
      expect(yield* timer(server)).toMatchObject([{ status: "active", away: null }])
    }),
  LONG,
)

it.live(
  "a deletion that was cut half way is finished after the restart, and the server is told",
  () =>
    Effect.gen(function* () {
      const { home, server, wire, top, copy } = yield* returned
      const kept = path.join(home.data, "keep-running", "away", top)
      const before = yield* Effect.promise(() => fs.readFile(path.join(kept, "meta.json"), "utf8"))
      wire.down = true
      yield* call(home, "DELETE", `/api/session/${top}`)
      yield* until(() => no(path.join(kept, "deleted")))
      yield* until(() => no(path.join(kept, "meta.json")))
      yield* home.stop
      // As it stood after the servers were noted and before the rest was gone.
      yield* Effect.promise(() => fs.writeFile(path.join(kept, "meta.json"), before))
      yield* Effect.promise(() => fs.writeFile(path.join(kept, "deleted"), "true"))
      wire.down = false
      yield* home.again
      yield* until(() => no(copy))
      yield* until(() => no(kept))
      expect((yield* call(server, "GET", `/api/session/${top}`)).status).toBe(404)
    }),
  LONG,
)

it.live(
  "a server on another database does not say that the chat was deleted, and the chat comes home from the right one",
  () =>
    Effect.gen(function* () {
      const { home, server, wire, top } = yield* there
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      yield* server.stop
      yield* swap(server, "rho.db", "mine.db")
      const other = yield* server.again
      wire.handler = other.handler
      yield* call(home, "POST", `${WINDOW}/${top}/back`)
      yield* Effect.promise(() => Bun.sleep(3_000))
      const now = (yield* call(home, "GET", WINDOW)).body[0]
      expect(now).toMatchObject({ want: "back" })
      expect(now.stopped).toBeFalsy()
      expect(now.error).not.toContain("deleted")
      yield* other.stop
      yield* swap(server, "rho.db", "other.db")
      yield* swap(server, "mine.db", "rho.db")
      const right = yield* server.again
      wire.handler = right.handler
      yield* settled(home, top, "home")
      expect(yield* said(home, top)).toContain("Prices: hello")
    }),
  LONG,
)

it.live(
  "what was said on a server after it was given up is put aside there when the chat comes again",
  () =>
    Effect.gen(function* () {
      const { home, server, wire, top } = yield* there
      const copy = path.join(server.home, "workspace", "shop")
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      wire.down = true
      yield* call(home, "POST", `${WINDOW}/${top}/run-here`)
      yield* settled(home, top, "home")
      yield* night(server, top, copy)
      const words = yield* said(server, top)
      wire.down = false
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      expect(yield* said(server, top)).not.toEqual(words)
      const here = path.join(server.data, "keep-running", "here")
      const [move] = yield* Effect.promise(() => fs.readdir(here))
      const aside = yield* Effect.promise(() => fs.readFile(path.join(here, move!, "old", "chats.json"), "utf8"))
      for (const text of words) expect(aside).toContain(JSON.stringify(text).slice(1, -1))
    }),
  LONG,
)

it.live(
  "a copy of the chat deleted in another database: the chat at work on the server stays",
  () =>
    Effect.gen(function* () {
      const { home, server, top } = yield* there
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      const copy = path.join(server.home, "workspace", "shop")
      const data = yield* within(home, Effect.flatMap(SessionTransfer.Service, (all) => all.export({ sessionID: top })))
      yield* home.stop
      yield* swap(home, "rho.db", "mine.db")
      const other = yield* home.again
      const location = Location.Ref.make({ directory: AbsolutePath.make(path.join(home.home, "shop")) })
      yield* within(
        other,
        Effect.flatMap(SessionTransfer.Service, (all) =>
          all.import({ data: { ...data, messages: [message("a copy")] }, location }),
        ),
      )
      expect((yield* call(other, "DELETE", `/api/session/${top}`)).status).toBeLessThan(300)
      // What a heard deletion starts has no answer to wait for.
      yield* Effect.promise(() => Bun.sleep(8_000))
      expect(yield* Effect.promise(() => no(path.join(home.data, "keep-running", "away", top, "meta.json")))).toBe(false)
      expect(yield* Effect.promise(() => no(copy))).toBe(false)
      expect((yield* call(server, "GET", `/api/session/${top}`)).status).toBe(200)
    }),
  LONG,
)

it.live(
  "the chat deleted on the server: the timer of its helper does not stay on there",
  () =>
    Effect.gen(function* () {
      const { home, server, top, helper } = yield* there
      yield* within(
        home,
        Effect.gen(function* () {
          const { db } = yield* Database.Service
          const [row] = yield* db.select().from(AutomationTable).all()
          yield* db
            .insert(AutomationTable)
            .values({ ...row!, id: Automation.ID.make("aut_helper"), session_id: helper, name: "Helper" })
        }),
      )
      yield* call(home, "POST", `${WINDOW}/${top}/go`, { machine: SERVER })
      yield* settled(home, top, "there")
      expect((yield* call(server, "DELETE", `/api/session/${top}`)).status).toBeLessThan(300)
      yield* call(home, "POST", `${WINDOW}/${top}/run-here`)
      yield* settled(home, top, "home")
      // The server is told after the press has its answer.
      yield* Effect.promise(() => Bun.sleep(8_000))
      expect((yield* timer(server)).filter((item) => item.status === "active")).toEqual([])
    }),
  LONG,
)
