import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import * as KeyDoor from "../src/rho/key-door"
import { remoteHandler } from "../src/rho/remote"
import { phoneRequired, REMOTE_ROUTES } from "../src/rho/remote-routes"

const homes: string[] = []
afterEach(() => Promise.all(homes.splice(0).map((home) => rm(home, { recursive: true, force: true }))))

// What this computer's own API says; every SECRET must stay here.
const answers: Record<string, unknown> = {
  "/api/skill": [{ id: "s1", name: "Slides", description: "Makes slides", path: "/home/SECRET/skills", content: "SECRET body", on: false }],
  "/api/mcp": [
    { name: "search", title: "Search", may: "ask", status: { status: "connected" } },
    { name: "crm", status: { status: "failed", error: "https://x?token=SECRET" }, integrationID: "crm" },
  ],
  "/api/vcs/pull-request": { access: "ready", items: [{ number: 7, title: "Fix the door", state: "open" }] },
  "/api/vcs/pushed": { access: "not_asked", items: [{ sessionID: "ses_here", branch: "fix" }, { sessionID: "ses_away", branch: "SECRET" }] },
  "/api/session/ses_here": { location: { directory: "HERE" } },
  "/api/session/ses_away": { location: { directory: "/somewhere/else" } },
  "/api/experimental/automation": [
    { id: "aut_here", name: "Morning notes", directory: "HERE", trigger: { type: "cron", cron: "0 8 * * *" }, tz: "UTC",
      action: { type: "prompt", prompt: "SECRET" }, status: "active", nextDueAt: 5, lastOutput: "SECRET", state: "SECRET" },
    { id: "aut_wait", name: "New order", directory: "HERE", trigger: { type: "event", server: "shop", event: "order", args: { k: "SECRET" } }, status: "paused" },
    { id: "aut_away", name: "SECRET", directory: "/somewhere/else", trigger: { type: "every", every: "1 hour" }, status: "active" },
  ],
  "/api/integration": [
    { id: "openai", name: "OpenAI", metadata: { note: "SECRET" }, methods: [{ type: "env", names: ["SECRET"] }],
      connections: [{ type: "credential", id: "crd_1", label: "Work key", method: "key" }, { type: "env", name: "SECRET_NAME" }] },
    { id: "anthropic", name: "Anthropic", methods: [],
      connections: [{ type: "credential", id: "crd_2", label: "SECRET@example.com", method: "oauth", status: { status: "needs_auth", message: "SECRET" } }] },
    { id: "mistral", name: "Mistral", methods: [], connections: [] },
  ],
}

async function setup() {
  const home = await mkdtemp(join(tmpdir(), "rho-remote-doors-"))
  homes.push(home)
  const project = join(home, "project")
  await mkdir(project)
  // Pull requests are asked for by project; the other lists need no folder.
  const phoneRoutes = phoneOnly.map(([method, route]) => [method, route === PULLS ? inFolder(project) : route] as const)
  const door = KeyDoor.makeDoor({ home })
  const reached: string[] = []
  const log: string[] = []
  const timers = (answers[TIMERS] as { id: string; directory: string }[]).map((timer) => ({
    ...timer,
    directory: timer.directory === "HERE" ? project : timer.directory,
  }))
  const api = async (path: string, init: RequestInit = {}) => {
    const route = path.split("?")[0]
    if (route === "/api/project") return Response.json([{ canonical: project }])
    if (route === "/api/info") return Response.json({ paths: { tmp: home } })
    if (route.startsWith("/api/session/")) {
      const { directory } = (answers[route] as { location: { directory: string } }).location
      return Response.json({ data: { location: { directory: directory === "HERE" ? project : directory } } })
    }
    const timer = timers.find((item) => route.startsWith(`${TIMERS}/${item.id}`))
    // The gate reads one timer to know its folder; no phone may.
    if (timer && !init.method) return Response.json({ data: timer })
    reached.push(`${init.method ?? "GET"} ${path}`)
    if (timer) return Response.json({ data: timer })
    if (route === TIMERS) return Response.json({ data: timers })
    if (route === PUSHED) return Response.json(answers[route])
    return Response.json({ location: { directory: "/home/SECRET" }, data: answers[route] ?? [] })
  }
  const handle = remoteHandler(api, async () => new Response("sessions"), { home, door, log: (line) => log.push(line) })
  const keys = KeyDoor.newKeys()
  const hello = { phoneKey: keys.publicKey, phoneNonce: Buffer.alloc(32, 7).toString("base64url"), name: "iPhone" }
  await door.open()
  const reveal = (await door.offer(hello))!
  await door.type(KeyDoor.digits({ ...reveal, ...hello }))
  const proof = (text: string, by = keys) =>
    Buffer.from(JSON.stringify(KeyDoor.seal(by, door.lock()!, { action: "ask", text }))).toString("base64url")
  const ask = (method: string, path: string, header?: string, body?: string) =>
    handle(new Request(`http://computer.relay${path}`, { method, body, headers: header ? { [KeyDoor.ASK_HEADER]: header } : {} }))
  return { door, log, reached, keys, proof, ask, home, project, uploads: join(home, "uploads"), phoneRoutes }
}

const TIMERS = "/api/experimental/automation"
const PULLS = "/api/vcs/pull-request"
const PUSHED = "/api/vcs/pushed"
const inFolder = (folder: string) => `${PULLS}?${new URLSearchParams({ "location[directory]": folder })}`
const phoneOnly = REMOTE_ROUTES.map(([method, route]) => [method, route.replace(":server", "search").replace(":skillID", "s1").replace(":automationID", "aut_here")] as const)
  // A phone's notices have a test of their own: their address is a different one for every phone. A chat's connectors
  // name a chat, which the tests at the end of this file do.
  .filter(
    ([method, route]) =>
      phoneRequired(method, route) && !route.includes("/push/") && !route.includes("/chat-connectors"),
  )

test("the let-in phone reads providers, skills and connectors and switches a skill or connector; no secret goes along", async () => {
  const { ask, proof, reached, project, phoneRoutes } = await setup()
  expect(phoneRoutes).toHaveLength(13)
  for (const [method, path] of phoneRoutes) {
    const response = await ask(method, path, proof(KeyDoor.asked(method, path)))
    expect({ path, status: response.status }).toEqual({ path, status: path.includes("aut_here") ? 204 : 200 })
    if (method === "GET") expect(await response.text()).not.toContain("SECRET")
  }
  expect(reached).toEqual(phoneRoutes.map(([method, path]) => `${method} ${path}`))
  const read = async (path: string) => {
    const response = await ask("GET", path, proof(KeyDoor.asked("GET", path)))
    return ((await response.json()) as { data: unknown }).data
  }
  expect(await read("/api/skill")).toEqual([{ id: "s1", name: "Slides", description: "Makes slides", on: false, path: "", content: "" }])
  expect(await read("/api/mcp")).toEqual([
    { name: "search", title: "Search", may: "ask", status: { status: "connected" } },
    { name: "crm", integrationID: "crm", status: { status: "failed", error: "" } },
  ])
  expect(await read(inFolder(project))).toEqual(answers["/api/vcs/pull-request"])
  expect(await (await ask("GET", PUSHED, proof(KeyDoor.asked("GET", PUSHED)))).json()).toEqual({
    access: "not_asked",
    items: [{ sessionID: "ses_here", branch: "fix" }],
  })
  const providers = (await read("/api/integration")) as { id: string; connections: { label?: string }[] }[]
  expect(providers.map((item) => [item.id, item.connections.map((c) => c.label)])).toEqual([
    ["openai", ["Work key", undefined]], ["anthropic", [""]], ["mistral", []],
  ])
})

test("a let-in phone chooses what a connector may do, all three, and the computer's log says which phone it was", async () => {
  const { ask, proof, reached, log } = await setup()
  const path = "/api/experimental/mcp/search/may"
  for (const may of ["never", "ask", "allow"]) {
    const body = JSON.stringify({ may })
    const text = KeyDoor.asked("PUT", path, new TextEncoder().encode(body))
    expect((await ask("PUT", path, proof(text), body)).status).toBe(200)
    // What it signed is what it gets: a relay cannot turn a "never" into an "allow".
    expect((await ask("PUT", path, proof(text), JSON.stringify({ may: "allow " }))).status).toBe(403)
  }
  expect(reached).toHaveLength(3)
  expect(log).toEqual(["never", "ask", "allow"].map((may) => `The phone "iPhone" asked for PUT ${path} (${may}): 200`))
})

test("a let-in phone reads, pauses, resumes and deletes the timers of folders it can reach, and never sees what they do", async () => {
  const { ask, proof, reached, log } = await setup()
  const sent = (method: string, path: string) => ask(method, path, proof(KeyDoor.asked(method, path)))
  expect(await (await sent("GET", TIMERS)).json()).toEqual({
    data: [
      { id: "aut_here", name: "Morning notes", trigger: { type: "cron", cron: "0 8 * * *" }, tz: "UTC", status: "active", nextDueAt: 5 },
      { id: "aut_wait", name: "New order", trigger: { type: "event" }, status: "paused" },
    ],
  })
  reached.length = 0
  for (const [method, end] of [["POST", "/pause"], ["POST", "/resume"], ["DELETE", ""]] as const) {
    const done = await sent(method, `${TIMERS}/aut_here${end}`)
    expect([done.status, await done.text()]).toEqual([204, ""])
    expect((await sent(method, `${TIMERS}/aut_away${end}`)).status).toBe(403)
    expect((await sent(method, `${TIMERS}/aut_here${end}?a=1`)).status).toBe(403)
  }
  expect((await sent("POST", `${TIMERS}/aut_here/run`)).status).toBe(403)
  expect(reached).toEqual([`POST ${TIMERS}/aut_here/pause`, `POST ${TIMERS}/aut_here/resume`, `DELETE ${TIMERS}/aut_here`])
  expect(log).toHaveLength(3)
})

test("pull requests are read only for a project the phone names: no folder, a folder outside or an upload is refused", async () => {
  const { ask, proof, reached, home, uploads } = await setup()
  const outside = join(home, "outside")
  // A phone may write files in the uploads folder, enough of them to look like a repository of its own.
  const made = join(uploads, "uploads")
  await mkdir(outside)
  await mkdir(made, { recursive: true })
  for (const path of [PULLS, inFolder(outside), inFolder(uploads), inFolder(made)])
    expect({ path, status: (await ask("GET", path, proof(KeyDoor.asked("GET", path)))).status }).toEqual({ path, status: 403 })
  expect(reached.filter((path) => path.includes(PULLS))).toEqual([])
})

test("the branches a chat pushed are read only for a chat the phone can reach", async () => {
  const { ask, proof, reached } = await setup()
  for (const [chat, status] of [["ses_here", 200], ["ses_away", 403], ["../x", 403]] as const) {
    const path = `${PUSHED}?${new URLSearchParams({ sessionID: chat })}`
    expect({ chat, status: (await ask("GET", path, proof(KeyDoor.asked("GET", path)))).status }).toEqual({ chat, status })
  }
  const twice = `${PUSHED}?sessionID=ses_here&sessionID=ses_away`
  expect((await ask("GET", twice, proof(KeyDoor.asked("GET", twice)))).status).toBe(403)
  expect(reached).toHaveLength(1)
})

test("being signed in is not enough: without this phone's own fresh proof for this very request, nothing is reached", async () => {
  const { ask, proof, reached, door, keys, phoneRoutes } = await setup()
  for (const [method, path] of phoneRoutes) {
    const text = KeyDoor.asked(method, path)
    const used = proof(text)
    await ask(method, path, used)
    reached.length = 0
    for (const [why, header] of [
      ["none", undefined], ["garbage", "x"], ["another phone", proof(text, KeyDoor.newKeys())], ["used", used],
      ["another address", proof(KeyDoor.asked(method, "/api/model"))], ["another method", proof(KeyDoor.asked("PATCH", path))],
      ["another query", proof(KeyDoor.asked(method, `${path}${path.includes("?") ? "&" : "?"}a=1`))],
      ["a sealed key", Buffer.from(JSON.stringify(KeyDoor.seal(keys, door.lock()!, { action: "add", provider: "openai", text }))).toString("base64url")],
    ] as const) expect({ why, status: (await ask(method, path, header)).status }).toEqual({ why, status: 403 })
    expect(reached).toEqual([])
  }
  const last = proof(KeyDoor.asked("GET", "/api/skill"))
  await door.remove(keys.publicKey)
  expect((await ask("GET", "/api/skill", last)).status).toBe(403)
  expect(reached).toEqual([])
})

test("a let-in phone signs its own notices on and off, under the id its pairing gives it and no other", async () => {
  const { ask, proof, reached, keys, door } = await setup()
  const at = (key: string) => `/api/experimental/push/device/${door.pushID(key)}`
  const own = at(keys.publicKey)
  expect(own).toMatch(/\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/)
  const body = JSON.stringify({ name: "iPhone" })
  const put = (path: string, said = body, by = keys) =>
    ask("PUT", path, proof(KeyDoor.asked("PUT", path, new TextEncoder().encode(said)), by), body)

  expect((await put(own)).status).toBe(200)
  expect((await ask("DELETE", own, proof(KeyDoor.asked("DELETE", own)))).status).toBe(200)
  expect(reached.splice(0)).toEqual([`PUT ${own}`, `DELETE ${own}`])

  // Another phone's address, whoever signs; its own with something added; its own with another body than it signed.
  const other = KeyDoor.newKeys()
  for (const path of [at(other.publicKey), `${own}?a=1`, `${own}/session/ses_here`, "/api/experimental/push/settings"])
    expect({ path, status: (await put(path)).status }).toEqual({ path, status: 403 })
  expect((await put(at(other.publicKey), body, other)).status).toBe(403)
  expect((await put(own, "{}")).status).toBe(403)
  expect((await ask("PUT", own, undefined, body)).status).toBe(403)
  const theirs = at(other.publicKey)
  expect((await ask("DELETE", theirs, proof(KeyDoor.asked("DELETE", theirs)))).status).toBe(403)
  for (const method of ["GET", "PATCH", "POST"])
    expect((await ask(method, own, proof(KeyDoor.asked(method, own)))).status).toBe(403)
  expect(reached).toEqual([])

  const last = proof(KeyDoor.asked("DELETE", own))
  await door.remove(keys.publicKey)
  expect((await ask("DELETE", own, last)).status).toBe(403)
  expect(reached).toEqual([])
})

test("one phone let in by two computers has another id at each, as the phone works it out, and each takes only its own", async () => {
  const [one, two] = [await setup(), await setup()]
  const hello = { phoneKey: one.keys.publicKey, phoneNonce: Buffer.alloc(32, 9).toString("base64url"), name: "iPhone" }
  await two.door.open()
  const reveal = (await two.door.offer(hello))!
  await two.door.type(KeyDoor.digits({ ...reveal, ...hello }))
  const at = (computer: typeof one) =>
    `/api/experimental/push/device/${KeyDoor.pushID(one.keys.publicKey, computer.door.lock()!.computerKey)}`
  expect(at(one)).not.toBe(at(two))
  for (const [here, there] of [[one, two], [two, one]] as const) {
    const sign = (path: string) => here.ask("DELETE", path, here.proof(KeyDoor.asked("DELETE", path), one.keys))
    expect((await sign(at(here))).status).toBe(200)
    expect((await sign(at(there))).status).toBe(403)
    expect(here.reached).toEqual([`DELETE ${at(here)}`])
  }
  // The same numbers stand in the phones' tests.
  expect(KeyDoor.pushID("A".repeat(43), "B".repeat(43))).toBe("d3d961d1-66a6-e962-a998-75a790e57a58")
})

test("a phone removed while its notices were being signed on gets none", async () => {
  const { door, keys, proof, home } = await setup()
  const own = `/api/experimental/push/device/${door.pushID(keys.publicKey)}`
  const reached: string[] = []
  const handle = remoteHandler(
    async (path, init) => {
      reached.push(`${init?.method} ${path}`)
      await door.remove(keys.publicKey)
      return Response.json({})
    },
    async () => new Response("sessions"),
    { home, door },
  )
  const header = proof(KeyDoor.asked("PUT", own, new TextEncoder().encode("{}")))
  const answer = await handle(
    new Request(`http://computer.relay${own}`, { method: "PUT", body: "{}", headers: { [KeyDoor.ASK_HEADER]: header } }),
  )
  expect(answer.status).toBe(403)
  expect(reached).toEqual([`PUT ${own}`, `DELETE ${own}`])
})

test("everything else is refused, with a good proof too: no install, no remove, no memory, no key, no letting itself in", async () => {
  const { ask, proof, reached } = await setup()
  for (const [method, path] of [
    ["PUT", "/api/experimental/mcp/x"], ["DELETE", "/api/experimental/mcp/x"], ["POST", "/api/experimental/mcp/x/app/call"],
    ["GET", "/api/integration/openai"], ["POST", "/api/integration/openai/connect/key"], ["POST", "/api/integration/openai/connect/oauth"],
    ["GET", "/api/credential"], ["POST", "/api/credential"], ["POST", "/api/credential/crd_1/activate"], ["DELETE", "/api/credential/crd_1"],
    ["GET", "/api/experimental/memory"], ["PATCH", "/api/experimental/memory"], ["DELETE", "/api/experimental/memory/project"], ["PATCH", "/api/experimental/memory/entry"],
    ["POST", "/api/experimental/skill"], ["GET", "/api/experimental/skill/s1/file/SKILL.md"], ["GET", "/api/experimental/plugin"],
    ["GET", "/api/experimental/key-door"], ["POST", "/api/experimental/key-door/open"], ["POST", "/api/experimental/key-door/close"],
    ["POST", "/api/experimental/key-door/type"], ["GET", "/api/pair"], ["POST", "/api/pair"], ["DELETE", "/api/pair/x"], ["GET", "/api/config"],
  ] as const) expect({ method, path, status: (await ask(method, path, proof(KeyDoor.asked(method, path)))).status }).toEqual({ method, path, status: 403 })
  expect(reached).toEqual([])
})


// The Chat side's own folders: one chat in a folder that is there, one whose folder is gone, one in the bare home and
// one outside Chats. In "link" mode the folder of all chats is a link to somewhere else; in "bare" mode nothing is made.
const CHAT = "ses_chat"
const GONE = "ses_gone"
const HOME_CHAT = "ses_home"
const AWAY = "ses_away"
const MEDIA = "a".repeat(64)

async function chatSetup(mode: "real" | "link" | "bare" = "real", letIn?: readonly string[]) {
  const home = await mkdtemp(join(tmpdir(), "rho-remote-chats-"))
  homes.push(home)
  const chats = join(home, "OpenRho", "Chats")
  if (mode === "link") {
    const elsewhere = join(home, "elsewhere")
    await mkdir(elsewhere, { recursive: true })
    await mkdir(join(home, "OpenRho"), { recursive: true })
    await symlink(elsewhere, chats, process.platform === "win32" ? "junction" : "dir")
  } else if (mode === "real") {
    await mkdir(join(chats, "2026-12-24-0f8c1d2e"), { recursive: true })
    await writeFile(join(chats, "2026-12-24-0f8c1d2e", "note.txt"), "a note")
  }
  const folders = {
    chat: join(chats, "2026-12-24-0f8c1d2e"),
    gone: join(chats, "2026-12-24-1a2b3c4d"),
    home,
    away: join(home, "elsewhere", "2026-12-24-9a8b7c6d"),
  }
  const known: Record<string, string> = {
    [CHAT]: folders.chat,
    [GONE]: folders.gone,
    [HOME_CHAT]: home,
    [AWAY]: folders.away,
  }
  const list = Object.entries(known).map(([id, directory]) => ({
    id,
    title: id,
    agent: "chat",
    location: { directory },
  }))
  const connectors = {
    location: { directory: "/home/SECRET" },
    data: {
      connectors: [
        {
          server: "search",
          name: "Search",
          does: "Finds things",
          connected: true,
          on: true,
          tokens: 120,
          path: "/home/SECRET/tools",
          secret: "SECRET",
        },
        { server: "crm", name: "CRM", connected: false, on: false, tokens: 0 },
      ],
      most: 2000,
      finding: 80,
      extra: "SECRET",
    },
  }
  const events = [CHAT, GONE, HOME_CHAT, AWAY]
    .map((id) => `data: ${JSON.stringify({ type: "session.created", sessionID: id })}\n\n`)
    .join("")
  const door = KeyDoor.makeDoor({ home })
  const reached: string[] = []
  const api = async (path: string, init: RequestInit = {}) => {
    const route = path.split("?")[0]
    if (route === "/api/project") return Response.json([])
    if (route === "/api/info") return Response.json({ paths: { tmp: home } })
    const one = /^\/api\/session\/(ses_[A-Za-z0-9]+)$/.exec(route)
    if (one && (init.method ?? "GET") === "GET") {
      if (!known[one[1]]) return Response.json({ error: "not_found" }, { status: 404 })
      return Response.json({
        data: {
          id: one[1],
          location: { directory: known[one[1]] },
          ...(one[1] === CHAT ? { media: `media:${MEDIA}` } : {}),
        },
      })
    }
    reached.push(`${init.method ?? "GET"} ${path}`)
    if (route === "/api/session") return Response.json({ data: list })
    if (route === "/api/session/active") return Response.json({ data: {} })
    if (route === "/api/event")
      return new Response(events, { headers: { "content-type": "text/event-stream" } })
    if (route === "/api/experimental/chat-connectors")
      return (init.method ?? "GET") === "GET" ? Response.json(connectors) : new Response(null, { status: 204 })
    return Response.json({ data: [] })
  }
  const handle = remoteHandler(api, async () => new Response("sessions"), { home, door, chats: () => letIn })
  const keys = KeyDoor.newKeys()
  const hello = { phoneKey: keys.publicKey, phoneNonce: Buffer.alloc(32, 5).toString("base64url"), name: "iPhone" }
  await door.open()
  const reveal = (await door.offer(hello))!
  await door.type(KeyDoor.digits({ ...reveal, ...hello }))
  const proof = (text: string, by = keys) =>
    Buffer.from(JSON.stringify(KeyDoor.seal(by, door.lock()!, { action: "ask", text }))).toString("base64url")
  const ask = (method: string, path: string, header?: string, body?: string) =>
    handle(new Request(`http://computer.relay${path}`, { method, body, headers: header ? { [KeyDoor.ASK_HEADER]: header } : {} }))
  return { ask, proof, reached, home, folders }
}

test("a Chat chat starts in a folder that is not there yet, and only the Chat agent with a folder of its own name", async () => {
  const { ask, proof, reached, home } = await chatSetup()
  const dir = join(home, "OpenRho", "Chats", "2026-12-24-9f8e7d6c")
  const start = async (said: string) => {
    const address = "/api/session"
    const response = await ask(
      "POST",
      address,
      proof(KeyDoor.asked("POST", address, new TextEncoder().encode(said))),
      said,
    )
    return response.status
  }
  const body = (agent: unknown, directory?: string) =>
    JSON.stringify({ ...(agent === undefined ? {} : { agent }), ...(directory === undefined ? {} : { location: { directory } }) })
  expect(await start(body("chat", dir))).toBe(200)
  expect(reached).toEqual(["POST /api/session"])
  reached.length = 0
  for (const [why, said] of [
    ["without agent", body(undefined, dir)],
    ["another agent", body("build", dir)],
    ["two levels deep", body("chat", `${dir}/notes`)],
    ["a walk up", body("chat", `${dir}/../../../escape`)],
    ["an encoded walk up", body("chat", `${dir}/%2e%2e/%2e%2e/escape`)],
    ["a wrong name", body("chat", join(home, "OpenRho", "Chats", "2026-12-24-9f8e7d6"))],
    ["the folder of all chats", body("chat", join(home, "OpenRho", "Chats"))],
    ["the home", body("chat", home)],
    ["a Windows path", body("chat", "C:\\Users\\me\\OpenRho\\Chats\\2026-12-24-9f8e7d6c")],
    ["no folder", body("chat")],
    ["an empty place", JSON.stringify({ agent: "chat", location: null })],
  ] as const)
    expect({ why, status: await start(said) }).toEqual({ why, status: 403 })
  expect(reached).toEqual([])

  // The folder of all chats is a link to somewhere else: nothing starts through it.
  const linked = await chatSetup("link")
  const through = join(linked.home, "OpenRho", "Chats", "2026-12-24-9f8e7d6c")
  const said = body("chat", through)
  const answer = await linked.ask(
    "POST",
    "/api/session",
    linked.proof(KeyDoor.asked("POST", "/api/session", new TextEncoder().encode(said))),
    said,
  )
  expect(answer.status).toBe(403)
  expect(linked.reached).toEqual([])

  // Nothing of OpenRho/Chats is there yet: the engine makes the whole way, so the chat may start.
  const bare = await chatSetup("bare")
  const fresh = body("chat", join(bare.home, "OpenRho", "Chats", "2026-12-24-7a6b5c4d"))
  const started = await bare.ask(
    "POST",
    "/api/session",
    bare.proof(KeyDoor.asked("POST", "/api/session", new TextEncoder().encode(fresh))),
    fresh,
  )
  expect(started.status).toBe(200)
  expect(bare.reached).toEqual(["POST /api/session"])
})

test("a chat whose folder is gone is reached, but the same folder named by a phone stays refused", async () => {
  const { ask, reached, folders } = await chatSetup()
  expect((await ask("GET", "/api/session/ses_gone")).status).toBe(200)
  expect((await ask("GET", "/api/session/ses_gone/message")).status).toBe(200)
  expect((await ask("GET", "/api/session/ses_unknown")).status).toBe(403)
  const named = `/api/fs/list?${new URLSearchParams({ "location[directory]": folders.gone })}`
  expect((await ask("GET", named)).status).toBe(403)
  expect(reached).toEqual(["GET /api/session/ses_gone/message"])

  // With the folder of all chats a link, a chat whose stored folder is gone stays out too.
  const linked = await chatSetup("link")
  expect((await linked.ask("GET", "/api/session/ses_gone")).status).toBe(403)
  const through = `/api/fs/list?${new URLSearchParams({ "location[directory]": linked.folders.gone })}`
  expect((await linked.ask("GET", through)).status).toBe(403)
  expect(linked.reached).toEqual([])
})

test("with one chat of the Chat side let in, only that chat and its folder are open: no other chat, no new one", async () => {
  const { ask, proof, reached, home, folders } = await chatSetup(undefined, [CHAT])
  expect((await ask("GET", "/api/session/ses_chat/message")).status).toBe(200)
  const list = (await (await ask("GET", "/api/session")).json()) as { data: Array<{ id: string }> }
  expect(list.data.map((item) => item.id)).toEqual([CHAT])
  const inFolder = (folder: string) => `/api/fs/list?${new URLSearchParams({ "location[directory]": folder })}`
  expect((await ask("GET", inFolder(folders.chat))).status).toBe(200)
  reached.length = 0

  // The whole computer's rule for chats of the Chat side would open each of these.
  const other = join(home, "OpenRho", "Chats", "2026-12-24-5e6f7a8b")
  await mkdir(other, { recursive: true })
  for (const path of ["/api/session/ses_gone", "/api/session/ses_gone/message", inFolder(folders.gone), inFolder(other)])
    expect({ path, status: (await ask("GET", path)).status }).toEqual({ path, status: 403 })
  const said = JSON.stringify({
    agent: "chat",
    location: { directory: join(home, "OpenRho", "Chats", "2026-12-24-9f8e7d6c") },
  })
  const started = await ask(
    "POST",
    "/api/session",
    proof(KeyDoor.asked("POST", "/api/session", new TextEncoder().encode(said))),
    said,
  )
  expect(started.status).toBe(403)
  expect(reached).toEqual([])
})

test("a chat in a folder of its own is listed, in the events, readable and writable; one in the bare home is not", async () => {
  const { ask, reached, folders } = await chatSetup()
  const list = (await (await ask("GET", "/api/session")).json()) as { data: Array<{ id: string }> }
  expect(list.data.map((item) => item.id)).toEqual([CHAT, GONE])
  const events = await (await ask("GET", "/api/event")).text()
  expect(events).toContain(CHAT)
  expect(events).toContain(GONE)
  expect(events).not.toContain(HOME_CHAT)
  expect(events).not.toContain(AWAY)
  const inChat = (route: string) => `${route}?${new URLSearchParams({ "location[directory]": folders.chat })}`
  expect((await ask("GET", inChat("/api/fs/list"))).status).toBe(200)
  expect((await ask("GET", inChat("/api/fs/read/note.txt"))).status).toBe(200)
  expect((await ask("GET", "/api/session/ses_chat/message")).status).toBe(200)
  // The chat's own answer shows a media blob, so the phone may then read it.
  expect((await ask("GET", "/api/session/ses_chat")).status).toBe(200)
  expect((await ask("GET", `/api/experimental/media/${MEDIA}`)).status).toBe(200)
  expect((await ask("POST", "/api/session/ses_chat/prompt", undefined, JSON.stringify({ text: "hello" }))).status).toBe(200)
  expect((await ask("GET", "/api/session/ses_home")).status).toBe(403)
  expect(reached.map((line) => line.split("?")[0])).toEqual([
    "GET /api/session",
    "GET /api/event",
    "GET /api/fs/list",
    "GET /api/fs/read/note.txt",
    "GET /api/session/ses_chat/message",
    "GET /api/experimental/media/" + MEDIA,
    "POST /api/session/ses_chat/prompt",
  ])
})

test("a chat's connectors are read and set only for a chat the phone reaches, and the answer is trimmed", async () => {
  const { ask, proof, reached } = await chatSetup()
  const address = (id: string) => `/api/experimental/chat-connectors?${new URLSearchParams({ sessionID: id })}`
  const read = async (id: string, header?: string) => {
    const path = address(id)
    const response = await ask("GET", path, header ?? proof(KeyDoor.asked("GET", path)))
    return { status: response.status, body: response.status === 200 ? await response.json() : undefined }
  }
  expect(await read(CHAT)).toEqual({
    status: 200,
    body: {
      data: {
        connectors: [
          { server: "search", name: "Search", does: "Finds things", connected: true, on: true, tokens: 120 },
          { server: "crm", name: "CRM", connected: false, on: false, tokens: 0 },
        ],
        most: 2000,
        finding: 80,
      },
    },
  })
  expect((await read(GONE)).status).toBe(200)
  for (const id of [HOME_CHAT, AWAY, "ses_unknown"])
    expect({ id, status: (await read(id)).status }).toEqual({ id, status: 403 })
  expect((await read(CHAT, "")).status).toBe(403)
  const bare = "/api/experimental/chat-connectors"
  expect((await ask("GET", bare, proof(KeyDoor.asked("GET", bare)))).status).toBe(403)

  const set = async (said: string, header?: string) =>
    (await ask("POST", bare, header ?? proof(KeyDoor.asked("POST", bare, new TextEncoder().encode(said))), said)).status
  expect(await set(JSON.stringify({ sessionID: CHAT, server: "search", on: true }))).toBe(204)
  expect(await set(JSON.stringify({ sessionID: GONE, server: "search", on: true }))).toBe(204)
  for (const said of [
    JSON.stringify({ sessionID: AWAY, server: "search", on: true }),
    JSON.stringify({ server: "search", on: true }),
    JSON.stringify({ sessionID: 7, server: "search", on: true }),
    "not json",
  ])
    expect({ said, status: await set(said) }).toEqual({ said, status: 403 })
  expect(await set(JSON.stringify({ sessionID: CHAT, server: "search", on: true }), "")).toBe(403)
  expect(reached.map((line) => line.split("?")[0])).toEqual([
    "GET /api/experimental/chat-connectors",
    "GET /api/experimental/chat-connectors",
    "POST /api/experimental/chat-connectors",
    "POST /api/experimental/chat-connectors",
  ])
})

test("a chat that has just come, in a folder that was not there a moment ago, is reached at once; a lost one is not", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-remote-doors-"))
  homes.push(home)
  const folder = join(home, "workspace", "shop")
  let arrived = false
  let asked = 0
  const api = async (path: string) => {
    if (path === "/api/project") {
      asked++
      return Response.json(arrived ? [{ canonical: folder }] : [])
    }
    if (path === "/api/info") return Response.json({ paths: { tmp: join(home, "tmp") } })
    if (path.startsWith("/api/session/ses_new") && arrived) return Response.json({ data: { location: { directory: folder } } })
    if (path.startsWith("/api/session/ses_lost")) return Response.json({ data: { location: { directory: home } } })
    return new Response(null, { status: 404 })
  }
  const handle = remoteHandler(api, async () => new Response("sessions"), { home })
  const ask = (id: string) => handle(new Request(`http://computer.relay/api/session/${id}`))
  expect((await ask("ses_new")).status).toBe(403)
  await mkdir(folder, { recursive: true })
  arrived = true
  expect((await ask("ses_new")).status).toBe(200)
  // Many refused at once share a look at the projects.
  asked = 0
  expect((await Promise.all(["ses_lost1", "ses_lost2", "ses_lost3", "ses_lost4"].map(ask))).map((answer) => answer.status)).toEqual([403, 403, 403, 403])
  expect(asked).toBeLessThan(4)
})

test("a chat that is put in its place anew says so to a window that listens, right after it was taken out", async () => {
  const home = await mkdtemp(join(tmpdir(), "rho-remote-doors-"))
  homes.push(home)
  let there = true
  let say = (_text: string) => {}
  const events = new ReadableStream<Uint8Array>({
    start: (controller) => void (say = (text) => controller.enqueue(new TextEncoder().encode(text))),
  })
  const api = async (path: string) => {
    if (path === "/api/event") return new Response(events, { headers: { "content-type": "text/event-stream" } })
    if (path === "/api/project") return Response.json([{ canonical: join(home, "shop") }])
    if (path === "/api/info") return Response.json({ paths: { tmp: join(home, "tmp") } })
    return there ? Response.json({ data: { location: { directory: join(home, "shop") } } }) : new Response(null, { status: 404 })
  }
  await mkdir(join(home, "shop"))
  const handle = remoteHandler(api, async () => new Response("sessions"), { home })
  const reader = (await handle(new Request("http://computer.relay/api/event"))).body!.getReader()
  const event = (type: string) => say(`data: ${JSON.stringify({ type, data: { sessionID: "ses_moved" } })}\n\n`)
  const next = reader.read()
  there = false
  event("session.deleted")
  await Bun.sleep(30)
  there = true
  event("session.created")
  const heard = await Promise.race([next, Bun.sleep(2_000).then(() => undefined)])
  expect(new TextDecoder().decode(heard?.value)).toContain("session.created")
})
