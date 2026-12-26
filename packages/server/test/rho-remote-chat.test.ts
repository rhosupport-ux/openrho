import fs from "node:fs/promises"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { expect } from "bun:test"
import { Effect } from "effect"
import { remoteHandler } from "@openrho/core/rho/remote"
import { sessionsHandler } from "@openrho/core/rho/remote-sessions"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { ServerFetch } from "../src/fetch"

const password = "synthetic-password"

/** A computer with three projects, and the phone's door to it with only the chats in `open` let in. */
const computer = Effect.gen(function* () {
  const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openrho-rho-remote-chat-")))
  const place = (name: string) => path.join(tmp.path, name)
  const [global, mine, other, home] = [place("global"), place("mine"), place("other"), place("home")]
  yield* Effect.promise(async () => {
    for (const folder of [global, path.join(mine, "deep"), other, path.join(home, ".ssh")])
      await fs.mkdir(folder, { recursive: true })
    await fs.writeFile(path.join(mine, "readme.txt"), "of my chat")
    await fs.writeFile(path.join(other, "secret.txt"), "OF-ANOTHER-CHAT")
    await fs.writeFile(path.join(home, ".ssh", "id_rsa"), "SYNTHETIC-PRIVATE-KEY")
  })
  const handler = yield* ServerFetch.make({
    password,
    database: { path: ":memory:" },
    config: { directory: global, project: false },
    fs: { filewatcher: false },
    models: { fetch: false },
  })
  const api = (route: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    headers.set("authorization", `Basic ${btoa(`opencode:${password}`)}`)
    return handler(new Request(new URL(route, "http://openrho.local"), { ...init, headers }))
  }
  const post = (route: string, body: unknown) =>
    api(route, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
  const chat = async (directory: string, parentID?: string) => {
    const made = await post("/api/session", { location: { directory }, ...(parentID ? { parentID } : {}) })
    expect(made.status).toBe(200)
    const read = (await made.json()) as { data?: { id: string }; id?: string }
    return (read.data?.id ?? read.id)!
  }
  const open: { ids: string[] | undefined } = { ids: [] }
  const handle = remoteHandler(api, sessionsHandler(api, { version: "test" }), { home, chats: () => open.ids })
  const phone = (method: string, route: string, body?: unknown, signal?: AbortSignal) =>
    handle(
      new Request(new URL(route, "http://computer.relay"), {
        method,
        signal,
        ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { "content-type": "application/json" } }),
      }),
    )
  return { api, post, chat, open, handle, phone, mine, other, home }
})

const at = (dir: string) => `location[directory]=${encodeURIComponent(dir)}`

it.live(
  "one chat let in: a yes from the phone is for once or for this chat, never for longer or further",
  () =>
    Effect.gen(function* () {
      const { api, post, chat, open, phone, mine } = yield* computer
      yield* Effect.promise(async () => {
        const id = await chat(mine)
        open.ids = [id]
        // Without its agents the server refuses instead of asking, and they load after the start.
        const ready = async () =>
          ((await (await api(`/api/agent?${at(mine)}`)).json()) as { data: unknown[] }).data.length > 0
        while (!(await ready())) await Bun.sleep(20)
        const ask = async (input: object) => {
          const made = await post(`/api/session/${id}/permission`, input)
          const asked = (await made.json()) as { data: { id: string; effect: string } }
          expect(asked.data.effect).toBe("ask")
          return asked.data.id
        }
        const waits = async (request: string) => (await api(`/api/session/${id}/permission/${request}`)).status === 200
        const saved = async () => (await api(`/api/permission/saved?${at(mine)}`)).json()
        const none = await saved()

        // A question with a rule to save: "always" and even "in this chat" would keep that rule for the project.
        const native = (request: string, body: object) =>
          phone("POST", `/api/session/${id}/permission/${request}/reply`, body)
        const shared = (request: string, decision: string) =>
          phone("POST", `/v1/sessions/openrho:${id}/approve`, { requestId: request, decision })
        const lasting = [undefined, "chat", "folder", "connector", "server", "everywhere"].map((scope) => ({
          name: `always, ${scope ?? "no scope"}`,
          send: (request: string) => native(request, { decision: "always", scope }),
        }))
        const results = []
        for (const { name, send } of [
          ...lasting,
          { name: "/v1 allow_always", send: (request: string) => shared(request, "allow_always") },
        ]) {
          const request = await ask({ action: "read", resources: [".env"], save: [`${name}.env`], agent: "build" })
          results.push({ name, status: (await send(request)).status, waits: await waits(request) })
        }
        expect(results).toEqual(results.map(({ name }) => ({ name, status: 403, waits: true })))
        expect(await saved()).toEqual(none)
        const rule = await ask({ action: "read", resources: [".env"], save: ["*.env"], agent: "build" })
        expect((await shared(rule, "allow")).status).toBe(200)
        expect(await waits(rule)).toBe(false)
        expect(await saved()).toEqual(none)

        // Without such a rule, "in this chat" is what it says, and everything further stays shut.
        const plain = await ask({ action: "read", resources: [".env"], agent: "build" })
        const reply = (body: object) => native(plain, body)
        expect((await reply({ decision: "always", scope: "everywhere" })).status).toBe(403)
        expect((await reply({ decision: "always", scope: "chat" })).status).toBe(204)
        expect(await waits(plain)).toBe(false)
        expect((await reply({ decision: "always", scope: "chat" })).status).toBe(404)
        const again = await ask({ action: "read", resources: [".env"], agent: "build" })
        expect((await native(again, { decision: "reject" })).status).toBe(204)
        expect(await saved()).toEqual(none)
      })
    }),
  30_000,
)

it.live(
  "one chat let in: the phone reads and writes in it, and sees nothing else of the computer",
  () =>
    Effect.gen(function* () {
      const { post, chat, open, phone, mine, other } = yield* computer
      yield* Effect.promise(async () => {
        const [mineID, siblingID, otherID] = [await chat(mine), await chat(mine), await chat(other)]
        open.ids = [mineID]
        await post(`/api/session/${mineID}/prompt`, { text: "from the terminal", delivery: "queue" })

        expect(
          (await phone("POST", `/api/session/${mineID}/prompt`, { text: "from the phone", delivery: "queue" })).status,
        ).toBeLessThan(300)
        const words = async () => (await phone("GET", `/api/session/${mineID}/message?order=asc&limit=50`)).text()
        const inbox = async () => (await phone("GET", `/api/session/${mineID}/inbox`)).text()
        const both = (await words()) + (await inbox())
        expect(both).toContain("from the terminal")
        expect(both).toContain("from the phone")

        for (const route of ["/api/session?parentID=null&archived=false&order=desc&limit=50", "/v1/sessions"]) {
          const list = await (await phone("GET", route)).text()
          expect(list).toContain(mineID)
          // Also not another chat of the same folder.
          expect(list).not.toContain(siblingID)
          expect(list).not.toContain(otherID)
        }
        const projects = await (await phone("GET", "/api/project")).text()
        expect(projects).toContain(mine)
        expect(projects).not.toContain(other)

        expect(await (await phone("GET", `/api/fs/read/readme.txt?${at(mine)}`)).text()).toContain("of my chat")
        expect((await phone("GET", `/api/model?${at(mine)}`)).status).toBe(200)

        for (const [method, route, body] of [
          ["GET", `/api/session/${siblingID}`],
          ["GET", `/api/session/${siblingID}/message`],
          ["POST", `/api/session/${otherID}/prompt`, { text: "hi", delivery: "queue" }],
          ["GET", `/v1/sessions/openrho:${otherID}/events?after=0`],
          ["POST", `/v1/sessions/openrho:${siblingID}/send`, { text: "hi", mode: "now" }],
          ["GET", `/api/fs/read/secret.txt?${at(other)}`],
          ["GET", `/api/fs/list?${at(other)}`],
          ["GET", `/api/agent?${at(other)}`],
          // What makes, copies, moves or ends a chat stays with the computer, for this chat too.
          ["POST", "/api/session", { location: { directory: mine } }],
          ["POST", "/v1/sessions", { harness: "openrho", folder: mine }],
          ["POST", `/api/session/${mineID}/fork`, {}],
          ["POST", `/api/session/${mineID}/move`, { location: { directory: mine } }],
          ["DELETE", `/api/session/${mineID}`],
          ["PATCH", `/api/session/${mineID}`, { permissions: [{ action: "*", resource: "*", effect: "allow" }] }],
          ["PATCH", `/api/session/${mineID}`, { title: "New", archived: true }],
          ["GET", "/api/guard/grant"],
          // The list of questions holds the words of every chat.
          ["GET", "/api/question"],
          ["POST", "/api/question", { questions: ["What does it cost?"] }],
          ["POST", "/api/question/que_1/answer", { revision: 0, answer: ["Red"] }],
          ["DELETE", "/api/question/que_1"],
          ["GET", "/api/skill"],
          ["GET", "/api/mcp"],
          ["GET", "/api/experimental/automation"],
          ["GET", `/api/vcs/pushed?sessionID=${mineID}`],
          // Another agent may be allowed more, and a typed command can end up in a shell line of the config.
          ["POST", `/api/session/${mineID}/agent`, { agent: "build" }],
          ["POST", `/api/session/${mineID}/command`, { name: "review", text: "!`cat ~/.ssh/id_rsa`" }],
          ["PUT", `/api/session/${mineID}/guard`, { choice: { mode: "big" } }],
          ["PUT", `/api/session/${mineID}/guard`, {}],
          ["POST", "/api/experimental/key-door/start"],
        ] as const) {
          const answer = await phone(method, route, body)
          expect({ method, route, status: answer.status }).toEqual({ method, route, status: 403 })
          expect(await answer.text()).toBe('{"error":"machine_scope"}')
        }
        expect(await (await phone("GET", "/api/info")).json()).toMatchObject({
          reach: "chats",
          version: expect.any(String),
        })
        expect((await phone("PATCH", `/api/session/${mineID}`, { title: "Named on the phone" })).status).toBe(204)
      })
    }),
  { timeout: 30_000 },
)

it.live(
  "the whole computer let in: the phone answers the questions of the chats it reaches, and knows of no others",
  () =>
    Effect.gen(function* () {
      const { api, post, chat, open, phone, mine, home } = yield* computer
      yield* Effect.promise(async () => {
        open.ids = undefined
        // A folder that is no project of this computer: its chats never go to a phone.
        const [reached, hidden] = [await chat(mine), await chat(home)]
        for (const [id, words] of [
          [reached, "Which door?"],
          [hidden, "Which safe?"],
        ])
          await post(`/api/session/${id}/form`, {
            title: "Questions",
            metadata: { kind: "question" },
            fields: [{ key: "q0", type: "string", description: words, custom: true }],
          })
        type Row = { id: string; words: string; revision: number }
        const rows = async (answer: Promise<Response>) => ((await (await answer).json()) as { data: Row[] }).data
        const all = await Bun.sleep(200).then(() => rows(api("/api/question")))
        expect(all.map((row) => row.words).toSorted()).toEqual(["Which door?", "Which safe?"])
        const [door, safe] = ["Which door?", "Which safe?"].map((words) => all.find((row) => row.words === words)!)

        expect((await rows(phone("GET", "/api/question"))).map((row) => row.words)).toEqual(["Which door?"])
        const say = (row: Row) =>
          phone("POST", `/api/question/${row.id}/answer`, { revision: row.revision, answer: ["Red"] })
        expect((await say(safe)).status).toBe(403)
        expect((await phone("DELETE", `/api/question/${safe.id}`)).status).toBe(403)
        expect((await say(door)).status).toBe(200)
        expect((await phone("POST", "/api/question", { questions: ["What does it cost?"] })).status).toBe(200)
        expect((await rows(phone("GET", "/api/question"))).map((row) => row.words)).toEqual(["What does it cost?"])
        expect((await rows(api("/api/question"))).map((row) => row.words).toSorted()).toEqual([
          "What does it cost?",
          "Which safe?",
        ])
      })
    }),
  { timeout: 30_000 },
)

it.live(
  "what a message brings along lies in the chat's folder, or came from this phone",
  () =>
    Effect.gen(function* () {
      const { chat, open, handle, phone, mine, other, home } = yield* computer
      yield* Effect.promise(async () => {
        const id = await chat(mine)
        open.ids = [id]
        await fs.symlink(path.join(home, ".ssh"), path.join(mine, "way-out"))
        const { paths } = (await (await phone("GET", "/api/info")).json()) as { paths: { tmp: string } }
        const uploads = path.join(paths.tmp, "uploads")
        const [others, own] = [crypto.randomUUID(), crypto.randomUUID()]
        await fs.mkdir(path.join(uploads, others), { recursive: true })
        await fs.writeFile(path.join(uploads, others, "photo.txt"), "OF-ANOTHER-CHAT")
        const attach = async (uri: unknown) =>
          (await phone("POST", `/api/session/${id}/prompt`, { text: "look", files: [{ uri }], resume: false })).status
        const file = (target: string) => pathToFileURL(target).href
        const upload = (folder: string, body: string) =>
          handle(
            new Request(
              `http://computer.relay/api/experimental/fs/write?${at(mine)}&path=${encodeURIComponent(path.join(uploads, folder, "photo.txt"))}`,
              { method: "POST", body, headers: { "content-type": "application/octet-stream" } },
            ),
          )
        try {
          for (const uri of [
            file(path.join(home, ".ssh", "id_rsa")),
            file(path.join(home, ".ssh")),
            ` ${file(path.join(home, ".ssh", "id_rsa"))}`,
            file(path.join(home, ".ssh", "id_rsa")).replace("file:", "FILE:"),
            `${file(path.join(home, ".ssh", "id_rsa"))}?start=1&end=2`,
            file(path.join(other, "secret.txt")),
            file(path.join(mine, "way-out", "id_rsa")),
            file(path.join(uploads, others, "photo.txt")),
            file(uploads),
            `media:${"a".repeat(64)}`,
            "https://example.test/",
            7,
          ])
            expect({ uri, status: await attach(uri) }).toEqual({ uri, status: 403 })
          expect((await phone("POST", `/api/session/${id}/prompt`, { text: "x", files: {} })).status).toBe(403)
          expect((await phone("POST", `/api/session/${id}/prompt`, { text: "x", skills: [{ id: "a" }] })).status).toBe(
            403,
          )
          expect(await attach(file(path.join(mine, "readme.txt")))).toBe(200)
          expect(await attach("data:text/plain;base64,aGk=")).toBe(200)

          // The uploads of other chats are neither listed nor read, nor written into.
          for (const route of [
            `/api/fs/list?${at(uploads)}`,
            `/api/fs/list?${at(path.join(uploads, others))}`,
            `/api/fs/read/photo.txt?${at(path.join(uploads, others))}`,
          ])
            expect({ route, status: (await phone("GET", route)).status }).toEqual({ route, status: 403 })
          expect((await upload(others, "mine now")).status).toBe(403)
          expect(await fs.readFile(path.join(uploads, others, "photo.txt"), "utf8")).toBe("OF-ANOTHER-CHAT")

          // The phone's own: written, written again after a lost answer, attached and read back.
          expect((await upload(own, "from the phone")).status).toBe(200)
          expect((await upload(own, "from the phone")).status).toBe(200)
          expect(await attach(file(path.join(uploads, own, "photo.txt")))).toBe(200)
          expect(await (await phone("GET", `/api/fs/read/photo.txt?${at(path.join(uploads, own))}`)).text()).toBe(
            "from the phone",
          )

          // The computer as a whole keeps what it had.
          open.ids = undefined
          expect(await attach(file(path.join(uploads, others, "photo.txt")))).toBe(200)
          expect((await phone("GET", `/api/fs/list?${at(uploads)}`)).status).toBe(200)
          // Back to one chat: what was seen before is shut again.
          open.ids = [await chat(other)]
          expect((await phone("GET", `/api/fs/read/photo.txt?${at(path.join(uploads, own))}`)).status).toBe(403)
        } finally {
          await fs.rm(path.join(uploads, others), { recursive: true, force: true })
          await fs.rm(path.join(uploads, own), { recursive: true, force: true })
        }
      })
    }),
  { timeout: 30_000 },
)

it.live(
  "a copied chat, and one that names another chat, are in the list and in the stream",
  () =>
    Effect.gen(function* () {
      const { api, post, chat, open, phone, mine } = yield* computer
      yield* Effect.promise(async () => {
        const first = await chat(mine)
        // There is no model here: the turn ends at once, but its message is in the chat, and only then can it be copied.
        await post(`/api/session/${first}/prompt`, { text: "hello" })
        await post(`/api/experimental/session/${first}/wait`, {})
        const forked = await post(`/api/session/${first}/fork`, {})
        expect({ status: forked.status, text: forked.ok || (await forked.text()) }).toEqual({ status: 200, text: true })
        const made = (await forked.json()) as { data: { id: string } }
        const copy = made.data.id
        open.ids = [copy]
        const list = async () => (await (await phone("GET", "/api/session")).json()) as { data: { id: string; metadata?: Record<string, unknown> }[] }
        expect((await list()).data.map((item) => item.id)).toEqual([copy])
        const program = { id: "gorho", name: "GoRho" }
        await api(`/api/session/${copy}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ metadata: { "openrho/startedBy": { sessionID: first, title: "First" }, "openrho/startedIn": program } }),
        })
        const listed = (await list()).data
        expect(listed.map((item) => item.id)).toEqual([copy])
        // The phone reads from here which program started the chat.
        expect(listed[0]!.metadata?.["openrho/startedIn"]).toEqual(program)

        const stop = new AbortController()
        const reader = (await phone("GET", "/api/event", undefined, stop.signal))
          .body!.pipeThrough(new TextDecoderStream())
          .getReader()
        let heard = ""
        const until = async (word: string) => {
          while (!heard.includes(word)) {
            const { done, value } = await reader.read()
            if (done) throw new Error(`never heard ${word}: ${heard.slice(0, 500)}`)
            heard += value
          }
        }
        await until("server.connected")
        await post(`/api/session/${first}/prompt`, { text: `not-for-you ${copy}`, resume: false })
        await post(`/api/session/${copy}/prompt`, { text: `quotes ${first} for-you`, resume: false })
        await until('for-you"')
        expect(heard).toContain(`quotes ${first}`)
        expect(heard).not.toContain("not-for-you")
        stop.abort()
      })
    }),
  { timeout: 30_000 },
)

it.live(
  "without a folder it answers for the chat's own, and it offers no commands",
  () =>
    Effect.gen(function* () {
      const { chat, open, phone, mine } = yield* computer
      yield* Effect.promise(async () => {
        open.ids = [await chat(mine)]
        expect(await (await phone("GET", "/api/location")).text()).toContain(mine)
        expect(await (await phone("GET", `/api/command?${at(mine)}`)).json()).toMatchObject({ data: [] })
      })
    }),
  { timeout: 30_000 },
)

it.live(
  "a helper the chat started comes along; a helper of another chat does not",
  () =>
    Effect.gen(function* () {
      const { chat, open, phone, mine } = yield* computer
      yield* Effect.promise(async () => {
        const [mineID, siblingID] = [await chat(mine), await chat(mine)]
        const [helper, stranger] = [await chat(mine, mineID), await chat(mine, siblingID)]
        const deeper = await chat(mine, helper)
        open.ids = [mineID]
        expect((await phone("GET", `/api/session/${helper}/message`)).status).toBe(200)
        expect((await phone("GET", `/api/session/${deeper}`)).status).toBe(200)
        expect((await phone("GET", `/api/session/${stranger}`)).status).toBe(403)
        // The chat that started a helper is not opened by letting the helper in.
        open.ids = [helper]
        expect((await phone("GET", `/api/session/${mineID}`)).status).toBe(403)
      })
    }),
  { timeout: 30_000 },
)

it.live(
  "the live stream carries only the chat let in, and nothing more from the moment it is ended",
  () =>
    Effect.gen(function* () {
      const { post, chat, open, phone, mine, other } = yield* computer
      yield* Effect.promise(async () => {
        const [mineID, otherID] = [await chat(mine), await chat(other)]
        open.ids = [mineID]
        const stop = new AbortController()
        const stream = await phone("GET", "/api/event", undefined, stop.signal)
        expect(stream.status).toBe(200)
        let heard = ""
        const reading = (async () => {
          const reader = stream.body!.pipeThrough(new TextDecoderStream()).getReader()
          for (;;) {
            const { done, value } = await reader.read()
            if (done) return
            heard += value
          }
        })().catch(() => undefined)
        const until = async (word: string) => {
          for (const end = Date.now() + 10_000; !heard.includes(word); ) {
            if (Date.now() > end) throw new Error(`never heard ${word}: ${heard.slice(0, 500)}`)
            await new Promise((resolve) => setTimeout(resolve, 20))
          }
        }
        await until("server.connected")
        await post(`/api/session/${otherID}/prompt`, { text: "other-marker", delivery: "queue" })
        await post(`/api/session/${mineID}/prompt`, { text: "mine-marker", delivery: "queue" })
        await until("mine-marker")
        expect(heard).not.toContain("other-marker")
        expect(heard).not.toContain(otherID)
        // Every event that came along names the chat; news about the rest of the computer does not.
        const events = heard.split("\n\n").filter((block) => block.startsWith("data:"))
        expect(events.slice(1).filter((block) => !block.includes(mineID))).toEqual([])

        open.ids = [otherID]
        await post(`/api/session/${mineID}/prompt`, { text: "after-the-end", delivery: "queue" })
        await post(`/api/session/${otherID}/prompt`, { text: "still-open", delivery: "queue" })
        await until("still-open")
        expect(heard).not.toContain("after-the-end")
        stop.abort()
        await reading
      })
    }),
  { timeout: 30_000 },
)

it.live(
  "a chat of the Chat side: its own folder, not the folder of the chat beside it",
  () =>
    Effect.gen(function* () {
      const { chat, open, phone, home } = yield* computer
      yield* Effect.promise(async () => {
        const [own, beside] = ["2026-12-25-abcdefgh", "2026-12-25-ijklmnop"].map((name) =>
          path.join(home, "OpenRho", "Chats", name),
        )
        for (const folder of [own, beside]) await fs.mkdir(folder, { recursive: true })
        const [id, other] = [await chat(own), await chat(beside)]
        open.ids = [id]
        expect((await phone("GET", `/api/session/${id}`)).status).toBe(200)
        expect((await phone("GET", `/api/session/${other}`)).status).toBe(403)
        expect((await phone("GET", `/api/fs/list?${at(own)}`)).status).toBe(200)
        expect((await phone("GET", `/api/fs/list?${at(beside)}`)).status).toBe(403)
        expect((await phone("GET", `/api/agent?${at(beside)}`)).status).toBe(403)
      })
    }),
  { timeout: 30_000 },
)

it.live(
  "a chat deeper in a project shows that project, and only the files below its own folder",
  () =>
    Effect.gen(function* () {
      const { chat, open, phone, mine } = yield* computer
      yield* Effect.promise(async () => {
        const deep = path.join(mine, "deep")
        await fs.mkdir(path.join(mine, ".git"))
        await fs.writeFile(path.join(mine, ".git", "HEAD"), "ref: refs/heads/main\n")
        const id = await chat(deep)
        open.ids = [id]
        expect((await phone("GET", `/api/session/${id}`)).status).toBe(200)
        expect((await phone("GET", `/api/fs/list?${at(deep)}`)).status).toBe(200)
        expect((await phone("GET", `/api/fs/list?${at(mine)}`)).status).toBe(403)
      })
    }),
  { timeout: 30_000 },
)

it.live(
  "a chat in the home folder can be let in; the files of that folder cannot",
  () =>
    Effect.gen(function* () {
      const { chat, open, phone, home, mine } = yield* computer
      yield* Effect.promise(async () => {
        const id = await chat(home)
        open.ids = [id]
        expect((await phone("GET", `/api/session/${id}/message`)).status).toBe(200)
        expect(await (await phone("GET", "/api/session")).text()).toContain(id)
        expect((await phone("GET", `/api/agent?${at(home)}`)).status).toBe(200)
        expect((await phone("GET", `/api/agent?${at(mine)}`)).status).toBe(403)
        for (const route of [
          `/api/fs/read/.ssh/id_rsa?${at(home)}`,
          `/api/fs/list?${at(home)}`,
          `/api/fs/read/id_rsa?${at(path.join(home, ".ssh"))}`,
          `/api/agent?${at(path.join(home, ".ssh"))}`,
        ])
          expect({ route, status: (await phone("GET", route)).status }).toEqual({ route, status: 403 })
      })
    }),
  { timeout: 30_000 },
)

it.live(
  "no chat let in: every call is refused; the whole computer let in: as before",
  () =>
    Effect.gen(function* () {
      const { chat, open, phone, mine, other } = yield* computer
      yield* Effect.promise(async () => {
        const [mineID, otherID] = [await chat(mine), await chat(other)]
        open.ids = []
        expect((await phone("GET", `/api/session/${mineID}`)).status).toBe(403)
        expect(await (await phone("GET", "/api/session")).text()).not.toContain("ses_")
        expect((await phone("GET", `/api/fs/read/readme.txt?${at(mine)}`)).status).toBe(403)
        open.ids = undefined
        const list = await (await phone("GET", "/api/session")).text()
        expect(list).toContain(mineID)
        expect(list).toContain(otherID)
        expect(await (await phone("GET", "/api/info")).json()).not.toHaveProperty("reach")
        expect((await phone("POST", "/api/session", { location: { directory: mine } })).status).toBe(200)
      })
    }),
  { timeout: 30_000 },
)
