import { afterEach, expect, test } from "bun:test"
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { CredentialVault } from "../src/rho/credential-vault"
import { readMachine, readProvisionedMachine } from "../src/rho/machine"
import { makeRhoPanels } from "../src/rho/panels"
import {
  chatsLetIn,
  letChatIn,
  noteOldWay,
  readRemoteSetting,
  startRemoteControl,
  writeRemoteSetting,
} from "../src/rho/remote"

// A stand-in for the RHOBEAR cloud: /v1/machines with the account session, /v1/relay/connect with the computer token.
function fakeCloud() {
  const machines = new Map<string, { token: string }>()
  const posts: unknown[] = []
  const dials: string[] = []
  const sockets: import("bun").ServerWebSocket<{ id: string }>[] = []
  let made = 0
  const said: string[] = []
  const names = new Map<string, string>()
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
      if (one && request.method === "GET")
        return machines.has(one[1])
          ? Response.json({
              machine: {
                id: one[1],
                name: names.get(one[1]),
                online: sockets.some((s) => s.data.id === one[1] && s.readyState === 1),
              },
            })
          : Response.json({ error: "machine_not_found" }, { status: 404 })
      if (one && request.method === "DELETE") {
        const had = machines.delete(one[1])
        sockets.filter((s) => s.data.id === one[1]).forEach((s) => s.close(1000, "removed"))
        return had ? Response.json({ ok: true }) : Response.json({ error: "machine_not_found" }, { status: 404 })
      }
      return new Response("no", { status: 404 })
    },
    websocket: {
      open(ws) {
        sockets.push(ws)
      },
      message(_ws, data) {
        const frame = JSON.parse(String(data))
        if (frame.type === "goodbye" || frame.type === "machine")
          said.push(frame.type === "goodbye" ? frame.reason : `hello:${frame.goodbye}`)
      },
    },
  })
  return {
    url: `http://127.0.0.1:${server.port}`,
    machines,
    posts,
    dials,
    sockets,
    said,
    names,
    open: () => sockets.filter((s) => s.readyState === 1),
    stop: () => server.stop(true),
  }
}

function vault(): CredentialVault & { values: Map<string, string> } {
  const values = new Map<string, string>()
  return {
    values,
    available: async () => null,
    get: async (id) => values.get(id) ?? null,
    probe: async (id) => values.get(id) ?? null,
    set: async (id, value) => {
      values.set(id, value)
    },
    delete: async (id) => {
      values.delete(id)
    },
  }
}

async function until(check: () => boolean | Promise<boolean>, ms = 8000) {
  const end = Date.now() + ms
  while (!(await check())) {
    if (Date.now() > end) throw new Error("timed out")
    await new Promise((r) => setTimeout(r, 20))
  }
}

const cleanup: Array<() => unknown> = []
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn()
})

async function setup(input: { asked?: boolean } = {}) {
  const cloud = fakeCloud()
  const home = await mkdtemp(join(tmpdir(), "rho-remote-test-"))
  cleanup.push(
    () => rm(home, { recursive: true, force: true }),
    () => cloud.stop(),
  )
  // Most of these are about a person who already said yes.
  if (input.asked !== false) await writeRemoteSetting(home, { enabled: true })
  const store = vault()
  const session = { url: cloud.url, sessionId: "session-1", token: "synthetic-session" }
  const signIn = async () => {
    await writeFile(
      join(home, "cloud.json"),
      JSON.stringify({
        url: cloud.url,
        email: "crew@example.test",
        signedInAt: "2026-12-20T00:00:00Z",
        sessionId: "session-1",
      }),
    )
    store.values.set("rho-session-session-1", "synthetic-session")
  }
  const start = () => {
    const remote = startRemoteControl({
      home,
      vault: store,
      target: "http://127.0.0.1:1",
      version: "test",
      pollMs: 30,
      info: () => ({ name: "Studio PC", os: "linux", harnesses: ["openrho"] }),
      reconnect: { baseMs: 20, maxMs: 100 },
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

test("a new sign-in reaches nothing until the person says yes, and no is kept", async () => {
  const { cloud, home, signIn, start } = await setup({ asked: false })
  await signIn()
  expect(readRemoteSetting(home)).toEqual({ enabled: false, ask: "first" })
  start()
  await new Promise((r) => setTimeout(r, 200))
  expect(cloud.posts).toEqual([])
  expect(cloud.dials).toEqual([])
  await writeRemoteSetting(home, { enabled: false })
  expect(readRemoteSetting(home)).toEqual({ enabled: false })
  await writeRemoteSetting(home, { enabled: true })
  await until(() => cloud.open().length === 1)
  expect(readRemoteSetting(home)).toEqual({ enabled: true })
})

test("a computer that was reachable before the question existed stays so, and says it once", async () => {
  const { cloud, home, signIn, start } = await setup()
  await signIn()
  const first = start()
  await until(() => cloud.open().length === 1)
  await first.stop()
  // Stopped by a shutdown or to make room for a newer version: that is no goodbye.
  expect(cloud.said).toEqual(["hello:true"])
  await rm(join(home, "remote.json"))
  expect(readRemoteSetting(home)).toEqual({ enabled: true, ask: "tell" })
  start()
  await until(() => cloud.dials.length === 2)
  await writeRemoteSetting(home, { enabled: true })
  expect(readRemoteSetting(home)).toEqual({ enabled: true })
})

test("the off switch closes the socket and keeps it closed; on dials again with the same computer", async () => {
  const { cloud, home, signIn, start } = await setup()
  await signIn()
  start()
  await until(() => cloud.open().length === 1)
  await writeRemoteSetting(home, { enabled: false })
  await until(() => cloud.open().length === 0)
  await new Promise((r) => setTimeout(r, 200))
  expect(cloud.dials.length).toBe(1)
  expect(cloud.said).toEqual(["hello:true", "switched_off"])
  await writeRemoteSetting(home, { enabled: true })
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
  await fetch(`${cloud.url}/v1/machines/${id}`, {
    method: "DELETE",
    headers: { authorization: "Bearer synthetic-session" },
  })
  // Off, the computer's record and its token go one after the other, so wait for the last of them.
  await until(
    () =>
      readRemoteSetting(home).enabled === false &&
      readMachine(session, home) === null &&
      !store.values.has("rho-machine-session-1"),
  )
  expect(readRemoteSetting(home).removed).toBe(true)
  await new Promise((r) => setTimeout(r, 200))
  expect(cloud.posts.length).toBe(1)
})

test("removed from the phone while secure storage is slow: the next look does not register it again", async () => {
  const { cloud, home, session, store, signIn, start } = await setup()
  const remove = store.delete
  store.delete = async (id) => {
    await new Promise((r) => setTimeout(r, 200))
    await remove(id)
  }
  await signIn()
  start()
  await until(() => cloud.open().length === 1)
  const id = [...cloud.machines.keys()][0]
  await fetch(`${cloud.url}/v1/machines/${id}`, {
    method: "DELETE",
    headers: { authorization: "Bearer synthetic-session" },
  })
  await until(() => readRemoteSetting(home).enabled === false && readMachine(session, home) === null)
  await new Promise((r) => setTimeout(r, 200))
  expect(cloud.posts.length).toBe(1)
  expect(cloud.open().length).toBe(0)
})

test("switched on again while the removed computer is still being forgotten: it waits, then registers as a new one", async () => {
  const { cloud, home, session, store, signIn, start } = await setup()
  const remove = store.delete
  let forgetting = false
  store.delete = async (id) => {
    forgetting = true
    await new Promise((r) => setTimeout(r, 300))
    await remove(id)
    forgetting = false
  }
  await signIn()
  const both = [start(), start()]
  await until(() => cloud.open().length === 1)
  const id = [...cloud.machines.keys()][0]
  await fetch(`${cloud.url}/v1/machines/${id}`, {
    method: "DELETE",
    headers: { authorization: "Bearer synthetic-session" },
  })
  await until(() => forgetting)
  await writeRemoteSetting(home, { enabled: true })
  while (forgetting) {
    expect(both.some((r) => r.holding())).toBe(false)
    expect(cloud.posts.length).toBe(1)
    await new Promise((r) => setTimeout(r, 5))
  }
  await until(() => cloud.open().length === 1)
  expect(cloud.posts.length).toBe(2)
  expect(readMachine(session, home)?.id).not.toBe(id)
  expect(readMachine(session, home)).not.toBeNull()
  expect(store.values.has("rho-machine-session-1")).toBe(true)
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
async function provision(
  home: string,
  url: string,
  token: string,
  mode = 0o600,
  id = "00000000-0000-4000-8000-0000000000aa",
) {
  await writeFile(join(home, "machine-provisioned.json"), JSON.stringify({ url, id, token }), { mode })
  await chmod(join(home, "machine-provisioned.json"), mode)
}

test("a server set up by RHOBEAR dials with its provisioned computer token and registers nothing", async () => {
  const { cloud, home, start } = await setup()
  cloud.machines.set("00000000-0000-4000-8000-0000000000aa", { token: "rho_mch_provisioned-by-the-cloud-1" })
  await provision(home, cloud.url, "rho_mch_provisioned-by-the-cloud-1")
  expect(readProvisionedMachine(home)).toEqual({
    url: cloud.url,
    id: "00000000-0000-4000-8000-0000000000aa",
    token: "rho_mch_provisioned-by-the-cloud-1",
  })
  start()
  await until(() => cloud.open().length === 1)
  expect(cloud.dials).toEqual(["Bearer rho_mch_provisioned-by-the-cloud-1"])
  expect(cloud.posts).toEqual([])
  await writeRemoteSetting(home, { enabled: false })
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

test("one chat let in: the computer dials with its whole self still shut, and the last one ended hangs up", async () => {
  const { cloud, home, signIn, start } = await setup({ asked: false })
  await signIn()
  start()
  await letChatIn(home, "session-1", "ses_a", true)
  await until(() => cloud.open().length === 1)
  expect(readRemoteSetting(home).enabled).toBe(false)
  // The question about the whole computer was not answered with this.
  expect(readRemoteSetting(home).ask).toBe("first")

  // A second chat needs no new connection.
  await letChatIn(home, "session-1", "ses_b", true)
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect(cloud.sockets).toHaveLength(1)

  // One ended: its open streams end with the connection, and the other chat is reachable again at once.
  await letChatIn(home, "session-1", "ses_a", false)
  await until(() => cloud.sockets.length === 2 && cloud.open().length === 1)
  expect(cloud.said).not.toContain("switched_off")

  await letChatIn(home, "session-1", "ses_b", false)
  await until(() => cloud.open().length === 0 && cloud.said.includes("switched_off"))
  expect(readRemoteSetting(home)).toEqual({ enabled: false, ask: "first" })
  expect(cloud.posts).toHaveLength(1)
})

test("chats let in belong to one sign-in, and a word about the whole computer ends them", async () => {
  const { cloud, home, signIn, start } = await setup({ asked: false })
  await letChatIn(home, "another-sign-in", "ses_a", true)
  await signIn()
  start()
  await new Promise((resolve) => setTimeout(resolve, 200))
  expect(cloud.dials).toEqual([])

  await letChatIn(home, "session-1", "ses_b", true)
  expect(readRemoteSetting(home).chats).toEqual({ session: "session-1", ids: ["ses_b"] })
  await until(() => cloud.open().length === 1)

  await writeRemoteSetting(home, { enabled: true })
  // The whole computer is reachable: nothing to add or to end chat by chat.
  await letChatIn(home, "session-1", "ses_c", true)
  await letChatIn(home, "session-1", "ses_b", false)
  expect(readRemoteSetting(home)).toEqual({ enabled: true })
  await writeRemoteSetting(home, { enabled: false })
  expect(chatsLetIn(readRemoteSetting(home), "session-1")).toEqual([])
  await until(() => cloud.open().length === 0)
})

test("from the whole computer to one chat: the connection for everything ends first", async () => {
  const { cloud, home, signIn, start } = await setup()
  await signIn()
  start()
  await until(() => cloud.open().length === 1)
  await writeRemoteSetting(home, { enabled: false })
  await letChatIn(home, "session-1", "ses_a", true)
  await until(() => cloud.sockets.length === 2 && cloud.open().length === 1)
})

test("only a chat's id is ever let in, and a file somebody wrote by hand lets nothing else in", async () => {
  const { home } = await setup({ asked: false })
  expect(() => letChatIn(home, "session-1", "../../etc", true)).toThrow()
  for (const chats of [
    "ses_a",
    { session: "session-1" },
    { session: "session-1", ids: ["", "*", 1, "ses_a/../b"] },
    { ids: ["ses_a"] },
  ]) {
    await writeFile(join(home, "remote.json"), JSON.stringify({ enabled: false, chats }))
    expect(chatsLetIn(readRemoteSetting(home), "session-1")).toEqual([])
  }
})

test("the terminal's answer: signed out nothing, then the chat, how many others, and a link without a secret", async () => {
  const { cloud, home, store, signIn, start } = await setup({ asked: false })
  const panels = makeRhoPanels({ home, vault: store })
  expect(await panels.remoteChat("ses_a")).toBeNull()
  expect(await panels.setRemoteChat("ses_a", true)).toBeNull()
  expect(readRemoteSetting(home).chats).toBeUndefined()

  await signIn()
  start()
  const looks = { count: 0 }
  const quiet = makeRhoPanels({ home, vault: { ...store, get: async (id) => (looks.count++, store.get(id)) } })
  await quiet.remoteChat("ses_a")
  expect(looks.count).toBe(0)
  expect(await panels.remoteChat("ses_a")).toEqual({ open: false, whole: false, others: 0, online: null })
  await panels.setRemoteChat("ses_b", true)
  expect(await panels.setRemoteChat("ses_a", true)).toMatchObject({ open: true, whole: false, others: 1 })
  await until(async () => (await panels.remoteChat("ses_a"))?.online === true)

  const { id } = [...cloud.machines].map(([id]) => ({ id }))[0]
  // As the phone apps work it out from the address they reach the computer by.
  const key = new Bun.CryptoHasher("sha256")
    .update(`opencode|${cloud.url}/v1/machines/${id}/c`)
    .digest("hex")
    .slice(0, 12)
  expect((await panels.remoteChat("ses_a"))?.link).toBe(`openrho://session/ses_a?server=${key}`)
  expect(await panels.setRemoteChat("ses_a", false)).toEqual({ open: false, whole: false, others: 1, online: null })
  await writeRemoteSetting(home, { enabled: true })
  expect(await panels.setRemoteChat("ses_a", false)).toMatchObject({ open: true, whole: true, others: 0 })
})

test("a computer whose old tunnel is gone says so until the person was told, signed in or not", async () => {
  const { home, store } = await setup({ asked: false })
  const panels = makeRhoPanels({ home, vault: store })
  expect(await panels.oldWay()).toEqual({ gone: false })
  noteOldWay(home)
  expect(await panels.oldWay()).toEqual({ gone: true })
  // It is no yes to our own way: that is asked as for everybody.
  expect(readRemoteSetting(home)).toEqual({ enabled: false, ask: "first" })
  expect(await panels.toldOldWay()).toEqual({ gone: false })
  expect(await panels.oldWay()).toEqual({ gone: false })
})

test("this computer is named as the account knows it, which is the name the phone shows", async () => {
  const { cloud, home, store, signIn, start } = await setup()
  await signIn()
  start()
  await until(() => cloud.open().length === 1)
  cloud.names.set("00000000-0000-4000-8000-000000000001", "Kitchen PC")
  expect((await makeRhoPanels({ home, vault: store }).remote())?.machine?.name).toBe("Kitchen PC")
})
