import { NodeFileSystem } from "@effect/platform-node"
import { Service } from "@openrho/client/effect/service"
import { OpenRho } from "@openrho/client/promise"
import { expect, test } from "bun:test"
import { Effect, Schema } from "effect"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { OPENRHO_VERSION } from "../src/version"
import { isolatedEnv } from "./fixture/environment"
import { cliName } from "@openrho/util/brand"
import { ServiceConfig } from "../src/services/service-config"

// Real `serve --service` processes driven by the real CLI commands and client. Only behavior that
// needs real processes lives here; the client's lifecycle decisions are covered by fixture tests in
// packages/client/test. Every case ends with exactly one live server, registered and answering on
// the configured port, which a stop removes without leftovers.

const entry = path.join(import.meta.dir, "../src/index.ts")
const serviceTest = process.platform === "win32" ? test.skip : test.concurrent

serviceTest(
  "racing restarts during concurrent starts leave one new server",
  async () => {
    await using home = await serviceHome()
    await ensure(home)
    const before = await settled(home)

    await Promise.all([
      cli(home, "service", "restart"),
      cli(home, "service", "restart"),
      cli(home, "service", "start"),
      ensure(home),
      ensure(home),
    ])

    const after = await steady(home)
    expect(after.pid).not.toBe(before.pid)
    await exited(before.pid)
    await stopped(home)
  },
  240_000,
)

serviceTest(
  "rho run changes over from the server an older program left running, and keeps its chats",
  async () => {
    await using home = await serviceHome()
    const at = (version: string, ...args: string[]) =>
      Bun.spawn([process.execPath, "--define", `OPENRHO_VERSION:"${version}"`, home.entry, ...args], {
        env: home.env,
        stdout: "pipe",
        stderr: "pipe",
      })
    const old = at("1.0.0", "serve", "--service")
    const before = await settled(home, "1.0.0")
    // With no model connected a run ends by itself, and its chat is kept.
    await at("1.0.0", "run", "before the update").exited

    const run = at("9.0.0", "run", "after the update")
    const said = await new Response(run.stderr).text()
    await run.exited

    expect(said).toContain("background server")
    const after = await settled(home)
    expect(after.pid).not.toBe(before.pid)
    await old.exited
    const chats = JSON.parse(await cli(home, "api", "get", "/api/session")) as { data: unknown[] }
    expect(chats.data).toHaveLength(2)
    await stopped(home)
  },
  240_000,
)

serviceTest(
  "version-agnostic clients keep an older server until a client requires the new version",
  async () => {
    await using home = await serviceHome()
    const old = Bun.spawn(
      [process.execPath, "--define", 'OPENRHO_VERSION:"2.0.0-old"', home.entry, "serve", "--service"],
      { env: home.env, stdout: "ignore", stderr: "ignore" },
    )
    const before = await settled(home, "2.0.0-old")

    await Promise.all([ensure(home), cli(home, "service", "start")])
    expect((await settled(home, "2.0.0-old")).pid).toBe(before.pid)

    await Promise.all([ensure(home, OPENRHO_VERSION), ensure(home), cli(home, "service", "start")])

    const after = await settled(home)
    expect(after.pid).not.toBe(before.pid)
    await old.exited
    await stopped(home)
  },
  240_000,
)

serviceTest(
  "an old-protocol server survives version-agnostic clients and yields to a required version",
  async () => {
    await using home = await serviceHome()
    await using old = Bun.spawn(
      [
        process.execPath,
        path.join(import.meta.dir, "fixture/old-protocol-service.ts"),
        home.registration,
        String(home.port),
      ],
      { stdout: "ignore", stderr: "inherit" },
    )
    await until(() => snapshot(home).then((state) => state.info))

    await expect(cli(home, "service", "start")).rejects.toThrow("incompatible health protocol")
    await expect(ensure(home)).rejects.toThrow("incompatible health protocol")
    expect(old.exitCode).toBe(null)

    await ensure(home, OPENRHO_VERSION)
    await old.exited
    await settled(home)
    await stopped(home)
  },
  240_000,
)

serviceTest(
  "an unrelated process on the port gets an actionable error, then the service starts",
  async () => {
    await using home = await serviceHome()
    using listener = Bun.serve({ hostname: "127.0.0.1", port: home.port, fetch: () => new Response("unrelated") })

    const conflict = await cli(home, "service", "start").then(
      () => undefined,
      (error: Error) => error.message,
    )
    // Who holds it is said when the computer tells in time: a container has no lsof, a busy machine is slow.
    expect(conflict).toMatch(
      new RegExp(
        `Managed service port ${home.port} on 127\\.0\\.0\\.1 is already in use by (PID ${process.pid} \\(|another process)`,
      ),
    )
    expect(conflict).toContain("rho service set port <port>")
    expect(await servers(home)).toEqual([])
    expect(await Bun.file(home.registration).exists()).toBe(false)

    await listener.stop(true)
    await cli(home, "service", "start")
    await settled(home)
    await stopped(home)
  },
  240_000,
)

serviceTest(
  "a server that fails to boot reports the failure without respawning",
  async () => {
    await using home = await serviceHome({ failBoot: true })

    await expect(cli(home, "service", "start")).rejects.toThrow("Background service failed to start")

    // A slow first boot can let a second startup attempt begin; it loses the port and exits.
    const info = await until(() => snapshot(home).then((state) => state.info))
    await observe(home, (state) => state.servers.length === 1 && state.servers[0] === info.pid)
    await stopped(home)
  },
  240_000,
)

// One service serves every RHOBEAR program, so no program's quit ends it; it ends itself once nothing uses it.
serviceTest(
  "a service that nothing uses ends itself, frees its port and leaves no registration",
  async () => {
    await using home = await serviceHome({ idleMs: 1_500 })
    await ensure(home)
    const { pid } = await settled(home)

    await until(async () => (signal(pid, 0) ? undefined : true))
    expect(await servers(home)).toEqual([])
    expect(await leftovers(home)).toEqual([])
    const server = Bun.serve({ hostname: "127.0.0.1", port: home.port, fetch: () => new Response() })
    await server.stop(true)
  },
  240_000,
)

// What a chat does by itself after a start is what its person pays for, so it is asked of a real server and a real kill.
serviceTest(
  "a chat at work goes on after a restart, and waits for its person after a crash or a stop",
  async () => {
    const asked: string[] = []
    // A model that never finishes, so the chat is at work whenever the server ends.
    await using model = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      idleTimeout: 0,
      async fetch(request) {
        asked.push(await request.text())
        return new Response(new ReadableStream({}), { headers: { "content-type": "text/event-stream" } })
      },
    })
    await using home = await serviceHome({ model: `http://127.0.0.1:${model.port}/v1` })
    const connect = async () => {
      const endpoint = await ensure(home)
      return OpenRho.make({ baseUrl: endpoint.url, headers: Service.headers(endpoint) })
    }
    const outcome = async (sessionID: string) => {
      const client = await connect()
      return until(async () => {
        const last = (await client.message.list({ sessionID, order: "desc", limit: 1 })).data[0]
        return last?.type === "idle" ? last : undefined
      })
    }

    const session = await (await connect()).session.create({ location: { directory: home.root } })
    await (await connect()).session.prompt({ sessionID: session.id, text: "Work on it" })
    await until(async () => (asked.length > 0 ? true : undefined))

    const beforeRestart = asked.length
    await cli(home, "service", "restart")
    await until(async () => (asked.length > beforeRestart ? true : undefined))

    const crashed = await settled(home)
    signal(crashed.pid, "SIGKILL")
    await exited(crashed.pid)
    const beforeCrash = asked.length
    expect(await outcome(session.id)).toMatchObject({ outcome: "failed", error: { type: "session.cut-off" } })

    // Its person says so: the same chat goes on.
    await (await connect()).session.synthetic({ sessionID: session.id, text: "Go on from there." })
    await until(async () => (asked.length > beforeCrash ? true : undefined))

    await stopped(home)
    const beforeStop = asked.length
    expect(await outcome(session.id)).toMatchObject({ outcome: "failed", error: { type: "session.cut-off" } })
    expect(asked.length).toBe(beforeStop)
    await stopped(home)
  },
  240_000,
)

// Two people signed in to one computer each run their own copy. A channel of its own gives the case a default port
// that nothing else on the machine uses.
serviceTest(
  "a second person on the computer gets a port of their own and keeps it",
  async () => {
    const channel = `two-people-${process.pid}-${Date.now()}`
    const shared = ServiceConfig.defaultPort(channel)
    const define = ["--define", `OPENRHO_CHANNEL:${JSON.stringify(channel)}`]
    const file = `service-${channel}.json`
    await using first = await serviceHome()
    await using second = await serviceHome()
    const person = (home: Home) => {
      const registration = path.join(home.root, "state", cliName, file)
      return {
        registration,
        config: path.join(home.root, "config", file),
        start: () =>
          Effect.runPromise(
            Service.ensure({
              file: registration,
              command: [process.execPath, ...define, home.entry, "serve", "--service"],
              env: home.env,
            }).pipe(Effect.provide(NodeFileSystem.layer)),
          ),
        stop: () => Effect.runPromise(Service.stop({ file: registration }).pipe(Effect.provide(NodeFileSystem.layer))),
      }
    }
    const one = person(first)
    const two = person(second)
    const own = ServiceConfig.ownPort(second.root)

    expect(new URL((await one.start()).url).port).toBe(String(shared))
    // Several programs of the second person start at once and still share one server.
    const started = await Promise.all([two.start(), two.start(), two.start()])
    expect(started.map((endpoint) => new URL(endpoint.url).port)).toEqual([String(own), String(own), String(own)])
    await until(async () => ((await servers(second)).length === 1 ? true : undefined))
    expect(await servers(first)).toHaveLength(1)

    // The first person's port stays as it was, and is written nowhere; the second person's is remembered.
    expect((await Bun.file(one.config).json()).port).toBeUndefined()
    expect((await Bun.file(two.config).json()).port).toBe(own)

    // The second person keeps that port when the first one is away, so an address saved for it goes on working.
    await two.stop()
    await one.stop()
    expect(new URL((await two.start()).url).port).toBe(String(own))
    await two.stop()
  },
  240_000,
)

// The registration of a crash can name a process number that something else has by now.
serviceTest.each([
  ["", "2000"],
  // No time is left to ask whose port it is, as when the holder answers very slowly.
  [", even when the wait runs out first", "1"],
])(
  "an old registration does not keep the second person on the first one's port%s",
  async (_, wait) => {
    const channel = `old-registration-${wait}-${process.pid}-${Date.now()}`
    const file = `service-${channel}.json`
    await using home = await serviceHome()
    const heard: string[] = []
    // Answers as the first person's service does: this password is not one it knows.
    using listener = Bun.serve({
      hostname: "127.0.0.1",
      port: ServiceConfig.defaultPort(channel),
      fetch: (request) => {
        heard.push(atob(request.headers.get("authorization")?.replace("Basic ", "") ?? ""))
        return new Response("", { status: 401 })
      },
    })
    const registration = path.join(home.root, "state", cliName, file)
    const config = path.join(home.root, "config", file)
    await fs.mkdir(path.dirname(registration), { recursive: true })
    await fs.mkdir(path.dirname(config), { recursive: true })
    await fs.writeFile(config, JSON.stringify({ password: "old", hostname: "127.0.0.1" }))
    await fs.writeFile(
      registration,
      JSON.stringify({
        id: "old",
        version: OPENRHO_VERSION,
        url: listener.url.origin,
        pid: process.pid,
        password: "old",
      }),
    )
    await using server = Bun.spawn(
      [process.execPath, "--define", `OPENRHO_CHANNEL:${JSON.stringify(channel)}`, home.entry, "serve", "--service"],
      {
        env: { ...home.env, OPENRHO_SERVICE_BIND_TIMEOUT_MS: wait },
        stdout: "ignore",
        stderr: "ignore",
      },
    )
    const info = await until(async () => {
      if (server.exitCode !== null) throw new Error(`The service ended with code ${server.exitCode}`)
      const found = await Bun.file(registration).json()
      return found.id === "old" ? undefined : found
    }, 120_000)
    expect(new URL(info.url).port).toBe(String(ServiceConfig.ownPort(home.root)))
    // The stranger was asked with the old password, so the service that came up has another one, and keeps it.
    const known = "old"
    expect(heard).toContain(`opencode:${known}`)
    expect(heard.some((one) => one.endsWith(info.password))).toBe(false)
    expect(await Bun.file(config).json()).toEqual({
      password: info.password,
      hostname: "127.0.0.1",
      port: ServiceConfig.ownPort(home.root),
    })
    server.kill("SIGTERM")
    await server.exited
  },
  240_000,
)

type Home = Awaited<ReturnType<typeof serviceHome>>
type Snapshot = Awaited<ReturnType<typeof snapshot>>

async function serviceHome(
  options: { readonly failBoot?: boolean; readonly idleMs?: number; readonly model?: string } = {},
) {
  // Bun resolves symlinks in the entry path, so process command lines carry the real directory.
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "openrho-service-lifecycle-")))
  const port = await availablePort()
  await fs.mkdir(path.join(root, "config"), { recursive: true })
  await fs.writeFile(path.join(root, "config", "service-local.json"), JSON.stringify({ port }))
  // A directory where the database file belongs makes boot fail after the server registers.
  if (options.failBoot) await fs.mkdir(path.join(root, "database"))
  // Servers spawned through this home's entry carry its path, so `servers()` sees only this home.
  const homeEntry = path.join(root, "openrho.ts")
  await fs.writeFile(homeEntry, `import ${JSON.stringify(entry)}\n`)
  const overrides = {
    OPENRHO_SERVICE_BIND_TIMEOUT_MS: "2000",
    OPENRHO_SERVICE_REGISTRATION_INTERVAL_MS: "100",
    ...(options.failBoot ? { OPENRHO_DB: path.join(root, "database") } : {}),
    ...(options.model === undefined
      ? {}
      : {
          OPENRHO_CONFIG_CONTENT: JSON.stringify({
            update: "disable",
            model: "test/test-model",
            providers: {
              test: {
                name: "Test",
                package: "aisdk:@ai-sdk/openai-compatible",
                settings: { apiKey: "test-key", baseURL: options.model },
                models: {
                  "test-model": {
                    name: "Test Model",
                    capabilities: { tools: true, input: ["text"], output: ["text"] },
                    cost: { input: 0, output: 0 },
                    limit: { context: 100_000, output: 10_000 },
                  },
                },
              },
            },
          }),
        }),
    ...(options.idleMs === undefined ? {} : { OPENRHO_SERVICE_IDLE_MS: String(options.idleMs) }),
  }
  const home = {
    root,
    port,
    entry: homeEntry,
    registration: path.join(root, "state", cliName, "service-local.json"),
    env: Object.fromEntries(
      Object.entries(isolatedEnv(root, overrides)).filter((entry): entry is [string, string] => entry[1] !== undefined),
    ),
    async [Symbol.asyncDispose]() {
      // Only a failed case leaves processes behind: servers, or CLI commands that could still spawn one.
      const pids = await processes(homeEntry)
      pids.forEach((pid) => signal(pid, "SIGKILL"))
      await Promise.all(pids.map((pid) => exited(pid).catch(() => undefined)))
      await fs.rm(root, { recursive: true, force: true })
    },
  }
  return home
}

async function cli(home: Home, ...args: string[]) {
  const child = Bun.spawn([process.execPath, home.entry, ...args], { env: home.env, stdout: "pipe", stderr: "pipe" })
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ])
  if (code !== 0) throw new Error(`openrho ${args.join(" ")} exited ${code}: ${stderr.trim()}`)
  return stdout.trim()
}

function ensure(home: Home, version?: string) {
  return Effect.runPromise(
    Service.ensure({
      file: home.registration,
      version,
      command: [process.execPath, home.entry, "serve", "--service"],
      env: home.env,
    }).pipe(Effect.provide(NodeFileSystem.layer)),
  )
}

/** One live server, registered and ready with the expected version on the configured port. */
async function settled(home: Home, version = OPENRHO_VERSION) {
  const state = await observe(home, (state) => isSettled(home, state, version))
  if (state.info === undefined) throw new Error("Settled service has no registration")
  return state.info
}

/** Settled, and still the same server after its registration self-check has run. The wait, not a fixed sleep,
 * tolerates a loaded machine where the replaced server lingers in the process list past the check itself. */
async function steady(home: Home) {
  const info = await settled(home)
  await observe(home, (state) => isSettled(home, state, OPENRHO_VERSION) && state.info?.id === info.id, 10_000)
  return info
}

function isSettled(home: Home, state: Snapshot, version: string) {
  return (
    state.info !== undefined &&
    state.info.version === version &&
    new URL(state.info.url).port === String(home.port) &&
    state.answer?.pid === state.info.pid &&
    state.servers.length === 1 &&
    state.servers[0] === state.info.pid
  )
}

/** Settled windows cover a loaded machine: a server boot is a full transpile, and the shared runner runs whole
 * suites on a 4-core box, where a window can need far more than 30 s without anything being wrong. */
async function observe(home: Home, accept: (state: Snapshot) => boolean, timeout = 90_000) {
  const deadline = Date.now() + timeout
  while (true) {
    const state = await snapshot(home)
    if (accept(state)) return state
    if (Date.now() >= deadline) throw new Error(`Service did not settle: ${JSON.stringify(state)}`)
    await Bun.sleep(100)
  }
}

async function until<A>(read: () => Promise<A | undefined>, timeout = 30_000) {
  const deadline = Date.now() + timeout
  while (true) {
    const value = await read()
    if (value !== undefined) return value
    if (Date.now() >= deadline) throw new Error("Timed out waiting for condition")
    await Bun.sleep(50)
  }
}

/** What a service that ended left in its state folder, without the key it keeps for what the person said yes to. */
async function leftovers(home: Home) {
  const files = await fs.readdir(path.dirname(home.registration)).catch(() => [])
  return files.filter((file) => file !== "guard.key")
}

/** Stopping leaves no server, no state files, and a free port. */
async function stopped(home: Home) {
  await Effect.runPromise(Service.stop({ file: home.registration }).pipe(Effect.provide(NodeFileSystem.layer)))
  // Allow the OS a moment to reap exited processes; `stop` itself waits for the owner to exit.
  await until(async () => ((await servers(home)).length === 0 ? true : undefined), 2_000).catch(() => undefined)
  expect(await servers(home)).toEqual([])
  expect(await leftovers(home)).toEqual([])
  const server = Bun.serve({ hostname: "127.0.0.1", port: home.port, fetch: () => new Response() })
  await server.stop(true)
}

async function snapshot(home: Home) {
  const info = await Bun.file(home.registration)
    .json()
    .then(Schema.decodeUnknownPromise(Service.Info))
    .catch(() => undefined)
  const answer =
    info === undefined
      ? undefined
      : await fetch(new URL("/api/info", info.url), {
          headers: Service.headers({
            url: info.url,
            auth:
              info.password === undefined
                ? undefined
                : { type: "basic", username: "opencode", password: info.password },
          }),
          signal: AbortSignal.timeout(1_000),
        })
          // Starting, stopping, and failed servers also report their PID, with a non-200 status.
          .then((response) => (response.ok ? (response.json() as Promise<{ readonly pid?: number }>) : undefined))
          .catch(() => undefined)
  return { info, answer, servers: await servers(home) }
}

/** Every live `serve --service` process started through this home's entry. */
function servers(home: Home) {
  return processes(home.entry + " serve --service")
}

async function processes(pattern: string) {
  const output = await Bun.$`pgrep -f ${pattern}`.nothrow().quiet().text()
  return output.split("\n").filter(Boolean).map(Number)
}

async function exited(pid: number) {
  const deadline = Date.now() + 10_000
  while (signal(pid, 0)) {
    if (Date.now() >= deadline) throw new Error(`Process ${pid} did not exit`)
    await Bun.sleep(25)
  }
}

function signal(pid: number, value: NodeJS.Signals | 0) {
  try {
    process.kill(pid, value)
    return true
  } catch {
    return false
  }
}

async function availablePort() {
  const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response() })
  const port = server.port
  await server.stop(true)
  if (port === undefined) throw new Error("Server did not bind a port")
  return port
}
