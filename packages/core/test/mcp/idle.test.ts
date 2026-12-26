import fs from "node:fs/promises"
import path from "node:path"
import { describe, expect } from "bun:test"
import BunSqlite from "bun:sqlite"
import { ConfigMCP } from "@openrho/schema/config/mcp"
import { Deferred, Effect, Fiber, Layer } from "effect"
import { TestClock } from "effect/testing"
import { tmpdirScoped } from "../fixture/tmpdir"
import { drain } from "../lib/clock"
import { testEffect } from "../lib/effect"
import { fakeStdio } from "./fixture/fake-stdio"
import { DIRECTORIES, stdio, until, worldWith, type Place } from "./harness"

const it = testEffect(Layer.empty)
const echo = (place: Place) => place.mcp.callTool({ server: "fixture", name: "echo" })
const local = (timeout?: ConfigMCP.Local["timeout"]) =>
  new ConfigMCP.Local({ type: "local", command: ["fake-mcp"], protocol: "legacy", timeout })

const database = tmpdirScoped().pipe(Effect.map((tmp) => path.join(tmp.path, "openrho.db")))
const saved = (file: string) =>
  Effect.sync(() => {
    const sqlite = new BunSqlite(file)
    const rows = sqlite.query("SELECT value FROM kv WHERE key LIKE 'mcp/tools/%'").all()
    sqlite.close()
    return JSON.stringify(rows)
  })

describe("a local server that is only there when used", () => {
  it.effect(
    "does not start with the folder once its tools are known, starts at the first call and stops after 10 idle minutes",
    () =>
      Effect.gen(function* () {
        const fake = fakeStdio()
        const file = yield* database
        const open = (directory: string) =>
          worldWith({ database: file }).pipe(
            Effect.flatMap((world) =>
              world.open({ directory, servers: { fixture: local() }, environment: fake.environment }),
            ),
          )
        const first = yield* open(DIRECTORIES[0])
        yield* first.settled("fixture")
        const listed = yield* first.mcp.tools()
        yield* until("the listing to be saved", saved(file), (rows) => rows.includes("templates"))
        yield* first.close
        expect(fake.state.running).toBe(0)

        const second = yield* open(DIRECTORIES[0])
        expect(yield* second.settled("fixture")).toEqual({ status: "connected" })
        expect(yield* second.mcp.tools()).toEqual(listed)
        expect(yield* second.mcp.instructions()).toMatchObject([{ instructions: "Call echo to check the server." }])
        yield* TestClock.adjust("1 hour")
        expect(fake.state.spawns).toBe(1)

        expect((yield* echo(second)).isError).toBe(false)
        expect(fake.state.spawns).toBe(2)
        yield* drain
        const tools = yield* second.mcp.tools()

        // Used again before the time is up, it stays that much longer.
        yield* TestClock.adjust("9 minutes")
        yield* echo(second)
        yield* TestClock.adjust("9 minutes")
        expect(fake.state.running).toBe(1)
        yield* TestClock.adjust("2 minutes")
        yield* until(
          "the server to stop",
          Effect.sync(() => fake.state.running),
          (running) => running === 0,
        )
        expect(yield* second.status("fixture")).toEqual({ status: "connected" })
        // The same tools, so that a chat's saved prompt stays valid.
        expect(yield* second.mcp.tools()).toEqual(tools)

        expect(
          (yield* Effect.all([echo(second), echo(second)], { concurrency: "unbounded" })).map((one) => one.isError),
        ).toEqual([false, false])
        expect(fake.state.spawns).toBe(3)
      }),
  )

  it.effect("one that lists nothing yet keeps running and starts with the folder", () =>
    Effect.gen(function* () {
      const fake = fakeStdio()
      fake.state.tools = []
      const file = yield* database
      const open = worldWith({ database: file }).pipe(
        Effect.flatMap((world) => world.open({ servers: { fixture: local() }, environment: fake.environment })),
      )
      const first = yield* open
      yield* first.settled("fixture")
      yield* until("the listing to be saved", saved(file), (rows) => rows.includes("templates"))
      yield* TestClock.adjust("30 minutes")
      yield* drain
      expect(fake.state.running).toBe(1)
      yield* first.close

      fake.state.tools = ["echo"]
      const second = yield* open
      yield* until("its tools", second.mcp.tools(), (tools) => tools.length === 1)
      expect(fake.state.spawns).toBe(2)
    }),
  )

  it.effect("says what is wrong when it can not start at its first use", () =>
    Effect.gen(function* () {
      const fake = fakeStdio()
      const file = yield* database
      const open = worldWith({ database: file }).pipe(
        Effect.flatMap((world) => world.open({ servers: { fixture: local() }, environment: fake.environment })),
      )
      const first = yield* open
      yield* first.settled("fixture")
      yield* until("the listing to be saved", saved(file), (rows) => rows.includes("templates"))
      yield* first.close
      fake.state.broken = "database is locked"
      const second = yield* open
      yield* second.settled("fixture")
      expect((yield* echo(second).pipe(Effect.flip)).message).toContain("database is locked")
      expect((yield* second.status("fixture"))?.status).toBe("failed")
    }),
  )

  it.effect("stays while a call runs, however long", () =>
    Effect.gen(function* () {
      const fake = fakeStdio()
      const place = yield* (yield* worldWith({ database: yield* database })).open({
        servers: { fixture: local({ execution: 7_200_000 }) },
        environment: fake.environment,
      })
      yield* place.settled("fixture")
      const answer = yield* Deferred.make<void>()
      fake.state.answer = answer
      const call = yield* echo(place).pipe(Effect.forkScoped)
      yield* drain
      yield* TestClock.adjust("45 minutes")
      expect(fake.state.running).toBe(1)
      yield* Deferred.succeed(answer, undefined)
      expect((yield* Fiber.join(call)).isError).toBe(false)
    }),
  )

  for (const [what, tools, timeout, after, running] of [
    ["one that keeps a page stays longer", ["navigate_page", "click"], undefined, "50 minutes", 1],
    ["one that starts processes stays longer", ["start_process"], undefined, "50 minutes", 1],
    ["one that connects stays longer", ["connect"], undefined, "50 minutes", 1],
    ["names in other spellings count too", ["createTerminal"], undefined, "50 minutes", 1],
    ["one that only lists sessions does not", ["list_sessions"], undefined, "11 minutes", 0],
    ["one that keeps a page stops after an hour", ["navigate_page", "click"], undefined, "61 minutes", 0],
    ["idle 0 keeps it running", ["echo"], { idle: 0 }, "5 hours", 1],
    ["idle sets the time", ["echo"], { idle: 60_000 }, "2 minutes", 0],
  ] as const)
    it.effect(what, () =>
      Effect.gen(function* () {
        const fake = fakeStdio()
        fake.state.tools = [...tools]
        const place = yield* (yield* worldWith({ database: yield* database })).open({
          servers: { fixture: local(timeout) },
          environment: fake.environment,
        })
        yield* place.settled("fixture")
        yield* drain
        yield* TestClock.adjust(after)
        yield* drain
        expect(fake.state.running).toBe(running)
      }),
    )

  for (const [what, tools, timeout, rests] of [
    ["one that nobody uses rests before its time when memory is short", ["echo"], undefined, true],
    ["one that keeps a page does not", ["navigate_page", "click"], undefined, false],
    ["one set to stay does not", ["echo"], { idle: 0 }, false],
  ] as const)
    it.effect(what, () =>
      Effect.gen(function* () {
        const fake = fakeStdio()
        fake.state.tools = [...tools]
        const file = yield* database
        const place = yield* (yield* worldWith({ database: file })).open({
          servers: { fixture: local(timeout) },
          environment: fake.environment,
        })
        yield* place.settled("fixture")
        yield* until("the listing to be saved", saved(file), (rows) => rows.includes("templates"))
        const [running] = yield* place.mcp.running()
        expect(running).toMatchObject({ name: "fixture", needed: !rests })
        expect(yield* place.mcp.rest(running.name)).toBe(rests)
        yield* drain
        expect(fake.state.running).toBe(rests ? 0 : 1)
        expect(yield* place.mcp.running()).toHaveLength(rests ? 0 : 1)
        expect(yield* place.status("fixture")).toEqual({ status: "connected" })
        // It comes back by itself.
        yield* place.mcp.callTool({ server: "fixture", name: tools[0] })
        expect(fake.state.running).toBe(1)
      }),
    )

  it.live("one shared by two folders ends with the last of them, and counts once", () =>
    Effect.gen(function* () {
      const tmp = (yield* tmpdirScoped()).path
      const file = path.join(tmp, "openrho.db")
      const world = yield* worldWith({ database: file })
      const server = stdio({ era: "modern" }, { pool: true, cwd: tmp, pids: path.join(tmp, "pids") })
      const first = yield* world.open({ directory: DIRECTORIES[0], servers: { fixture: server } })
      const second = yield* world.open({ directory: DIRECTORIES[1], servers: { fixture: server } })
      yield* first.settled("fixture")
      yield* second.settled("fixture")
      yield* until("the listing to be saved", saved(file), (rows) => rows.includes("templates"))
      const name = (yield* first.mcp.running())[0].name
      expect(yield* first.mcp.rest(name)).toBe(false)
      expect(yield* first.mcp.running()).toEqual([])
      expect(yield* second.mcp.running()).toHaveLength(1)
      yield* until("the second to know what the server offers", second.mcp.rest(name), (gone) => gone)
      expect(yield* second.mcp.rest(name)).toBe(false)
      expect(
        (yield* Effect.promise(() => fs.readFile(path.join(tmp, "pids"), "utf8"))).trim().split("\n"),
      ).toHaveLength(1)
    }),
  )

  it.live("shows its prompts and files without running, and starts for one of them", () =>
    Effect.gen(function* () {
      const tmp = (yield* tmpdirScoped()).path
      const file = path.join(tmp, "openrho.db")
      const pids = path.join(tmp, "pids")
      const started = Effect.promise(() => fs.readFile(pids, "utf8")).pipe(
        Effect.map((text) => text.split("\n").filter(Boolean).length),
      )
      const open = worldWith({ database: file }).pipe(
        Effect.flatMap((world) => world.open({ servers: { fixture: stdio({ era: "legacy" }, { pids }) } })),
        Effect.tap((place) => place.settled("fixture")),
      )
      const first = yield* open
      const prompts = yield* until("prompts", first.mcp.prompts(), (list) => list.length > 0)
      const catalog = yield* first.mcp.resourceCatalog()
      yield* until("the listing to be saved", saved(file), (rows) => rows.includes("templates"))
      yield* first.close

      const second = yield* open
      expect(yield* second.mcp.prompts()).toEqual(prompts)
      expect(yield* second.mcp.resourceCatalog()).toEqual(catalog)
      expect(yield* started).toBe(1)
      expect(yield* second.mcp.resources({ server: "fixture" })).toEqual(catalog)
      expect(yield* started).toBe(2)
    }),
  )
})
