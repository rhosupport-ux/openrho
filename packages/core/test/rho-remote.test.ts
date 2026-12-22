import { afterEach, expect, test } from "bun:test"
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { CredentialVault } from "../src/rho/credential-vault"
import { readMachine, readProvisionedMachine } from "../src/rho/machine"
import { readRemoteSetting, startRemoteControl, writeRemoteSetting } from "../src/rho/remote"

// A stand-in for the RHOBEAR cloud: /v1/machines with the account session, /v1/relay/connect with the computer token.
function fakeCloud() {
  const machines = new Map<string, { token: string }>()
  const posts: unknown[] = []
  const dials: string[] = []
  const sockets: import("bun").ServerWebSocket<{ id: string }>[] = []
  let made = 0
  const server = Bun.serve<{ id: string }>({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request, srv) {
      const url = new URL(request.url)
      const auth = request.headers.get("authorization") ?? ""
      if (url.pathname === "/v1/relay/connect") {
        dials.push(auth)
        const entry = [...machines].find(([, m]) => `Bearer ${m.token}` === auth)
        if (!entry) return new Response("unauthorized", { status: 401 })
        return srv.upgrade(request, { data: { id: entry[0] } }) ? undefined : new Response("bad", { status: 400 })
      }
      if (auth !== "Bearer synthetic-session") return Response.json({ error: "unauthorized" }, { status: 401 })
      if (url.pathname === "/v1/machines" && request.method === "POST") {
        posts.push(await request.json())
        const id = `00000000-0000-4000-8000-00000000000${++made}`
        const token = `rho_mch_synthetic-token-number-${made}`
        machines.set(id, { token })
        return Response.json({ machine: { id, name: "Studio PC" }, token }, { status: 201 })
      }
      const one = /^\/v1\/machines\/([^/]+)$/.exec(url.pathname)
      if (one && request.method === "GET") return machines.has(one[1]) ? Response.json({ machine: { id: one[1], online: sockets.some((s) => s.data.id === one[1] && s.readyState === 1) } }) : Response.json({ error: "machine_not_found" }, { status: 404 })
      if (one && request.method === "DELETE") {
        const had = machines.delete(one[1])
        sockets.filter((s) => s.data.id === one[1]).forEach((s) => s.close(1000, "removed"))
        return had ? Response.json({ ok: true }) : Response.json({ error: "machine_not_found" }, { status: 404 })
      }
      return new Response("no", { status: 404 })
    },
    websocket: { open(ws) { sockets.push(ws) }, message() {} },
  })
  return { url: `http://127.0.0.1:${server.port}`, machines, posts, dials, sockets, open: () => sockets.filter((s) => s.readyState === 1), stop: () => server.stop(true) }
}

function vault(): CredentialVault & { values: Map<string, string> } {
  const values = new Map<string, string>()
  return { values, available: async () => null, get: async (id) => values.get(id) ?? null, probe: async (id) => values.get(id) ?? null,
    set: async (id, value) => { values.set(id, value) }, delete: async (id) => { values.delete(id) } }
}

async function until(check: () => boolean | Promise<boolean>, ms = 8000) {
  const end = Date.now() + ms
  while (!(await check())) {
    if (Date.now() > end) throw new Error("timed out")
    await new Promise((r) => setTimeout(r, 20))
  }
}

const cleanup: Array<() => unknown> = []
afterEach(async () => { for (const fn of cleanup.splice(0).reverse()) await fn() })

async function setup() {
  const cloud = fakeCloud()
  const home = await mkdtemp(join(tmpdir(), "rho-remote-test-"))
  cleanup.push(() => rm(home, { recursive: true, force: true }), () => cloud.stop())
  const store = vault()
  const session = { url: cloud.url, sessionId: "session-1", token: "synthetic-session" }
  const signIn = async () => {
    await writeFile(join(home, "cloud.json"), JSON.stringify({ url: cloud.url, email: "crew@example.test", signedInAt: "2026-12-20T00:00:00Z", sessionId: "session-1" }))
    store.values.set("rho-session-session-1", "synthetic-session")
  }
  const start = () => {
    const remote = startRemoteControl({
      home, vault: store, target: "http://127.0.0.1:1", version: "test", pollMs: 30,
      info: () => ({ name: "Studio PC", os: "linux", harnesses: ["openrho"] }), reconnect: { baseMs: 20, maxMs: 100 },
    })
    cleanup.push(() => remote.stop())
    return remote
  }
  return { cloud, home, store, session, signIn, start }
}

test("signed in: registers this computer once and dials the relay with its own token, and reuses it next start", async () => {
  const { cloud, home, session, signIn, start } = await setup()
  await signIn()
  const first = start()
  await until(() => cloud.open().length === 1)
  expect(cloud.posts).toEqual([{ name: "Studio PC", os: "linux", harnesses: ["openrho"] }])
  expect(cloud.dials).toEqual(["Bearer rho_mch_synthetic-token-number-1"])
  expect(readMachine(session, home)?.id).toBe("00000000-0000-4000-8000-000000000001")
  await first.stop()
  await until(() => cloud.open().length === 0)
  start()
  await until(() => cloud.open().length === 1)
  expect(cloud.posts.length).toBe(1)
})

test("signed out: nothing is registered and nothing dials", async () => {
  const { cloud, start } = await setup()
  start()
  await new Promise((r) => setTimeout(r, 200))
  expect(cloud.posts).toEqual([])
  expect(cloud.dials).toEqual([])
})

test("the off switch closes the socket and keeps it closed; on dials again with the same computer", async () => {
  const { cloud, home, signIn, start } = await setup()
  await signIn()
  start()
  await until(() => cloud.open().length === 1)
  writeRemoteSetting(home, { enabled: false })
  await until(() => cloud.open().length === 0)
  await new Promise((r) => setTimeout(r, 200))
  expect(cloud.dials.length).toBe(1)
  writeRemoteSetting(home, { enabled: true })
  await until(() => cloud.open().length === 1)
  expect(cloud.posts.length).toBe(1)
})

test("signing out closes the socket", async () => {
  const { cloud, home, signIn, start } = await setup()
  await signIn()
  start()
  await until(() => cloud.open().length === 1)
  await rm(join(home, "cloud.json"))
  await until(() => cloud.open().length === 0)
})

test("removed from the phone: the computer forgets its token, turns remote control off and does not re-register", async () => {
  const { cloud, home, session, store, signIn, start } = await setup()
  await signIn()
  start()
  await until(() => cloud.open().length === 1)
  const id = [...cloud.machines.keys()][0]
  await fetch(`${cloud.url}/v1/machines/${id}`, { method: "DELETE", headers: { authorization: "Bearer synthetic-session" } })
  await until(() => readRemoteSetting(home).enabled === false)
  expect(readRemoteSetting(home).removed).toBe(true)
  expect(readMachine(session, home)).toBeNull()
  expect(store.values.has("rho-machine-session-1")).toBe(false)
  await new Promise((r) => setTimeout(r, 200))
  expect(cloud.posts.length).toBe(1)
})

test("two OpenRho processes on one computer keep one relay connection between them", async () => {
  const { cloud, signIn, start } = await setup()
  await signIn()
  const both = [start(), start()]
  await until(() => cloud.open().length === 1)
  await new Promise((r) => setTimeout(r, 300))
  expect(cloud.open().length).toBe(1)
  expect(cloud.posts.length).toBe(1)
  expect(both.filter((r) => r.holding()).length).toBe(1)
  // When the one holding it stops, the other takes the connection over as the same computer.
  await both.find((r) => r.holding())!.stop()
  await until(() => cloud.open().length === 1 && cloud.dials.length >= 2)
  expect(cloud.posts.length).toBe(1)
})

// A server RHOBEAR sets up (rhobear-builds spaces/image/cloud-init.yaml) is registered by the cloud when it is built:
// its Rho home holds that computer's record and token (0600). It has no session and no credential store (a headless
// Linux box has no secret service), so remote control dials with that token and registers nothing.
async function provision(home: string, url: string, token: string, mode = 0o600, id = "00000000-0000-4000-8000-0000000000aa") {
  await writeFile(join(home, "machine-provisioned.json"), JSON.stringify({ url, id, token }), { mode })
  await chmod(join(home, "machine-provisioned.json"), mode)
}

test("a server set up by RHOBEAR dials with its provisioned computer token and registers nothing", async () => {
  const { cloud, home, start } = await setup()
  cloud.machines.set("00000000-0000-4000-8000-0000000000aa", { token: "rho_mch_provisioned-by-the-cloud-1" })
  await provision(home, cloud.url, "rho_mch_provisioned-by-the-cloud-1")
  expect(readProvisionedMachine(home)).toEqual({ url: cloud.url, id: "00000000-0000-4000-8000-0000000000aa", token: "rho_mch_provisioned-by-the-cloud-1" })
  start()
  await until(() => cloud.open().length === 1)
  expect(cloud.dials).toEqual(["Bearer rho_mch_provisioned-by-the-cloud-1"])
  expect(cloud.posts).toEqual([])
  writeRemoteSetting(home, { enabled: false })
  await until(() => cloud.open().length === 0)
})

test("a provisioned record anyone else can read, or that is not a computer token for an https cloud, is ignored", async () => {
  const { cloud, home, start } = await setup()
  await provision(home, cloud.url, "rho_mch_provisioned-by-the-cloud-1", 0o644)
  expect(readProvisionedMachine(home)).toBeNull()
  await provision(home, cloud.url, "not-a-computer-token")
  expect(readProvisionedMachine(home)).toBeNull()
  await provision(home, "http://cloud.example.test", "rho_mch_provisioned-by-the-cloud-1")
  expect(readProvisionedMachine(home)).toBeNull()
  start()
  await new Promise((r) => setTimeout(r, 200))
  expect(cloud.dials).toEqual([])
})
