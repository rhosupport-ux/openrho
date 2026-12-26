import fs from "node:fs/promises"
import path from "node:path"
import { Database } from "bun:sqlite"
import { describe, expect } from "bun:test"
import { OpenRho } from "@openrho/client"
import { Effect } from "effect"
import { tmpdirScoped } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { eventually } from "../../core/test/lib/eventually"
import { ServerFetch } from "../src/fetch"

const home = Effect.gen(function* () {
  const dir = (yield* tmpdirScoped("openrho-questions-")).path
  const [global, project] = ["global", "project"].map((name) => path.join(dir, name))
  yield* Effect.promise(async () => {
    await Promise.all([global, project].map((item) => fs.mkdir(item, { recursive: true })))
    await fs.writeFile(path.join(global, "openrho.json"), "{}")
  })
  return { global, project, database: path.join(dir, "openrho.db") }
})
type Home = Effect.Success<typeof home>

/** The engine itself. It closes with its scope, and another one starts on the same files. */
const engine = Effect.fnUntraced(function* (at: Home) {
  const handler = yield* ServerFetch.make({
    app: { version: "test" },
    database: { path: at.database },
    config: { directory: at.global, project: true, claude: false },
    models: { fetch: false },
    fs: { filewatcher: false },
  })
  return OpenRho.make({
    baseUrl: "http://openrho.local",
    fetch: Object.assign((input: string | URL | Request, init?: RequestInit) => handler(new Request(input, init)), {
      preconnect: fetch.preconnect,
    }),
  })
})
type Api = Effect.Success<ReturnType<typeof engine>>

const open = (at: Home, api: Api) => Effect.promise(() => api.session.create({ location: { directory: at.project } }))

const field = (words: string, labels: string[] = ["Red (Recommended)", "Blue"], key = "q0") => ({
  key,
  title: "Short",
  description: words,
  type: "string" as const,
  options: labels.map((label) => ({ value: label, label, description: `About ${label}` })),
  custom: true,
})

/** What the question tool puts up. */
const ask = (api: Api, sessionID: string, fields: ReturnType<typeof field>[], why?: string[]) =>
  Effect.promise(() =>
    api.session.form.create({
      sessionID,
      title: "Questions",
      metadata: { kind: "question", ...(why ? { why } : {}) },
      fields: fields as [ReturnType<typeof field>],
    }),
  )

const rows = (api: Api, done?: boolean) => Effect.promise(() => api.question.list(done ? { done: true } : undefined))
const waitFor = (api: Api, count: number) => eventually(rows(api), (list) => list.length === count)
const answer = (api: Api, row: { id: string; revision: number }, ...words: string[]) =>
  Effect.promise(() => api.question.answer({ questionID: row.id, revision: row.revision, answer: words }))
const fails = (promise: () => Promise<unknown>) =>
  Effect.promise(() =>
    promise().then(
      () => undefined,
      (error: unknown) => error as { _tag?: string; question?: unknown },
    ),
  )

/** The words a person sent to a chat, whether its agent has read them or not. */
const told = (api: Api, sessionID: string) =>
  Effect.promise(async () => {
    const [waiting, read] = await Promise.all([api.session.inbox.list({ sessionID }), api.message.list({ sessionID })])
    return [
      ...read.data.flatMap((message) => (message.type === "user" ? [message.text] : [])),
      ...waiting.flatMap((item) => (item.type === "user" ? [item.payload.text] : [])),
    ]
  })

describe("the list of questions", () => {
  it.live("takes an answer into the card its chat waits on", () =>
    Effect.gen(function* () {
      const at = yield* home
      const api = yield* engine(at)
      const chat = yield* open(at, api)
      const card = yield* ask(api, chat.id, [field("Which door?")], ["The paint is ordered today"])
      const [row] = yield* waitFor(api, 1)
      expect(row).toMatchObject({
        state: "open",
        by: "chat",
        sessionID: chat.id,
        directory: at.project,
        words: "Which door?",
        why: "The paint is ordered today",
        advice: "Red (Recommended)",
        choices: [
          { label: "Red (Recommended)", detail: "About Red (Recommended)" },
          { label: "Blue", detail: "About Blue" },
        ],
        here: true,
      })

      expect(yield* answer(api, row, "Blue")).toMatchObject({ state: "done", answer: ["Blue"] })
      const detail = yield* Effect.promise(() => api.session.form.get({ sessionID: chat.id, formID: card.id }))
      expect(detail.state).toEqual({ status: "answered", answer: { q0: "Blue" } })
      expect(yield* told(api, chat.id)).toEqual([])
      expect(yield* rows(api)).toEqual([])
      expect(yield* rows(api, true)).toHaveLength(1)
    }),
  )

  it.live("keeps a question over a restart, and its late answer reaches the chat as a message", () =>
    Effect.gen(function* () {
      const at = yield* home
      const chat = yield* Effect.scoped(
        Effect.gen(function* () {
          const api = yield* engine(at)
          const chat = yield* open(at, api)
          yield* ask(api, chat.id, [field("Which door?")])
          yield* waitFor(api, 1)
          return chat
        }),
      )
      const api = yield* engine(at)
      const [row] = yield* rows(api)
      expect(row).toMatchObject({ state: "open", words: "Which door?", sessionID: chat.id })
      expect(yield* answer(api, row, "Green, like the fence")).toMatchObject({ state: "done" })
      expect(yield* told(api, chat.id)).toEqual(["> Which door?\n\nGreen, like the fence"])
    }),
  )

  it.live("holds the answers of one card until none of its questions is open", () =>
    Effect.gen(function* () {
      const at = yield* home
      const chat = yield* Effect.scoped(
        Effect.gen(function* () {
          const api = yield* engine(at)
          const chat = yield* open(at, api)
          yield* ask(api, chat.id, [field("Which door?"), field("Which wall?", ["Left", "Right"], "q1")])
          const [first] = yield* waitFor(api, 2)
          expect(first.words).toBe("Which door?")
          expect(yield* answer(api, first, "Blue")).toMatchObject({ state: "saved", answer: ["Blue"] })
          return chat
        }),
      )
      const api = yield* engine(at)
      const [second, first] = yield* rows(api)
      expect([second.state, first.state]).toEqual(["open", "saved"])
      // Until the chat has it, an answer is changed in its place.
      expect(yield* answer(api, first, "Red (Recommended)")).toMatchObject({ state: "saved" })
      expect(yield* told(api, chat.id)).toEqual([])
      yield* answer(api, second, "Left")
      expect(yield* told(api, chat.id)).toEqual(["> Which door?\n\nRed (Recommended)\n\n> Which wall?\n\nLeft"])
      expect(yield* rows(api)).toEqual([])
    }),
  )

  it.live("sends a saved answer on at the next start, when the engine ended before its chat had it", () =>
    Effect.gen(function* () {
      const at = yield* home
      const chat = yield* Effect.scoped(
        Effect.gen(function* () {
          const api = yield* engine(at)
          const chat = yield* open(at, api)
          yield* ask(api, chat.id, [field("Which door?"), field("Which wall?", ["Left", "Right"], "q1")])
          const [first] = yield* waitFor(api, 2)
          yield* answer(api, first, "Blue")
          return chat
        }),
      )
      const db = new Database(at.database)
      db.run("delete from question where words = 'Which wall?'")
      db.close()
      const api = yield* engine(at)
      yield* waitFor(api, 0)
      expect(yield* told(api, chat.id)).toEqual(["> Which door?\n\nBlue"])
    }),
  )

  it.live("keeps a question whose folder is closed while the engine goes on", () =>
    Effect.gen(function* () {
      const at = yield* home
      const api = yield* engine(at)
      const chat = yield* open(at, api)
      yield* ask(api, chat.id, [field("Which door?")])
      yield* waitFor(api, 1)
      yield* Effect.promise(() => api.debug.location.evict({ location: { directory: at.project } }))
      // Seen after the closing, as it comes after it.
      yield* ask(api, chat.id, [field("Which wall?")])
      const door = (yield* waitFor(api, 2)).find((row) => row.words === "Which door?")
      yield* answer(api, door!, "Blue")
      expect(yield* told(api, chat.id)).toEqual(["> Which door?\n\nBlue"])
    }),
  )

  it.live("puts the same question of the same chat on one row", () =>
    Effect.gen(function* () {
      const at = yield* home
      const api = yield* engine(at)
      const chat = yield* open(at, api)
      const other = yield* open(at, api)
      const card = yield* ask(api, chat.id, [field("Which door?")])
      const [row] = yield* waitFor(api, 1)
      yield* Effect.promise(() =>
        api.session.form.reply({ sessionID: chat.id, formID: card.id, answer: { q0: "Blue" } }),
      )
      yield* waitFor(api, 0)
      yield* ask(api, chat.id, [field("  which   DOOR? ")])
      const [again] = yield* waitFor(api, 1)
      expect(again).toMatchObject({ id: row.id, state: "open" })
      expect(again.answer).toBeUndefined()
      expect(again.revision).toBeGreaterThan(row.revision)
      yield* ask(api, other.id, [field("Which door?")])
      yield* waitFor(api, 2)
    }),
  )

  it.live("refuses an answer to a row that changed since, and shows it as it is", () =>
    Effect.gen(function* () {
      const at = yield* home
      const api = yield* engine(at)
      const chat = yield* open(at, api)
      yield* ask(api, chat.id, [field("Which door?")])
      const [row] = yield* waitFor(api, 1)
      yield* answer(api, row, "Blue")
      const refused = yield* fails(() =>
        api.question.answer({ questionID: row.id, revision: row.revision, answer: ["Red (Recommended)"] }),
      )
      expect(refused).toMatchObject({ _tag: "QuestionChangedError", question: { id: row.id, answer: ["Blue"] } })
      expect(yield* told(api, chat.id)).toEqual([])

      // Seen as it is now, it can still be changed: the chat had the first one already, so it gets a message.
      const [now] = yield* rows(api, true)
      yield* answer(api, now, "Red (Recommended)")
      expect(yield* told(api, chat.id)).toEqual(["> Which door?\n\nRed (Recommended)"])
    }),
  )

  it.live("lets only one of two devices answer that saw the same row", () =>
    Effect.gen(function* () {
      const at = yield* home
      const chat = yield* Effect.scoped(
        Effect.gen(function* () {
          const api = yield* engine(at)
          const chat = yield* open(at, api)
          yield* ask(api, chat.id, [field("Which door?")])
          yield* waitFor(api, 1)
          return chat
        }),
      )
      const api = yield* engine(at)
      const [row] = yield* rows(api)
      const both = yield* Effect.promise(() =>
        Promise.allSettled(
          ["Red (Recommended)", "Blue"].map((words) =>
            api.question.answer({ questionID: row.id, revision: row.revision, answer: [words] }),
          ),
        ),
      )
      expect(both.map((one) => one.status).toSorted()).toEqual(["fulfilled", "rejected"])
      expect(yield* told(api, chat.id)).toHaveLength(1)
    }),
  )

  it.live("takes a late answer to a helper's question to the chat it works for", () =>
    Effect.gen(function* () {
      const at = yield* home
      const [chat, helper] = yield* Effect.scoped(
        Effect.gen(function* () {
          const api = yield* engine(at)
          const chat = yield* open(at, api)
          const helper = yield* Effect.promise(() =>
            api.session.create({ location: { directory: at.project }, parentID: chat.id }),
          )
          const card = yield* ask(api, helper.id, [field("Which wall?")])
          const [row] = yield* waitFor(api, 1)
          expect(row.sessionID).toBe(chat.id)
          // While the helper waits, its own card takes the answer.
          yield* answer(api, row, "Blue")
          const detail = yield* Effect.promise(() => api.session.form.get({ sessionID: helper.id, formID: card.id }))
          expect(detail.state).toEqual({ status: "answered", answer: { q0: "Blue" } })
          yield* ask(api, helper.id, [field("Which door?")])
          yield* waitFor(api, 1)
          return [chat, helper]
        }),
      )
      const api = yield* engine(at)
      const [row] = yield* rows(api)
      yield* answer(api, row, "Blue")
      expect(yield* told(api, chat.id)).toEqual(["> Which door?\n\nBlue"])
      expect(yield* told(api, helper.id)).toEqual([])
    }),
  )

  it.live("leaves a secret and a yes to their chat, and writes no such answer down", () =>
    Effect.gen(function* () {
      const at = yield* home
      const api = yield* engine(at)
      const chat = yield* open(at, api)
      const card = yield* ask(api, chat.id, [field("What is the password of the shop?", [])])
      yield* Effect.promise(() =>
        api.session.form.create({
          sessionID: chat.id,
          title: "SHOP_KEY",
          metadata: { kind: "env-secret" },
          fields: [{ key: "value", type: "string", title: "SHOP_KEY" }],
        }),
      )
      const list = yield* waitFor(api, 2)
      expect(list.map((row) => row.here)).toEqual([false, false])
      for (const row of list)
        expect(
          yield* fails(() => api.question.answer({ questionID: row.id, revision: row.revision, answer: ["x"] })),
        ).toMatchObject({ _tag: "ForbiddenError" })

      yield* Effect.promise(() =>
        api.session.form.reply({ sessionID: chat.id, formID: card.id, answer: { q0: "hunter2-hunter2" } }),
      )
      yield* waitFor(api, 1)
      const [asked] = (yield* rows(api, true)).filter((row) => row.state === "done")
      expect(asked.words).toBe("What is the password of the shop?")
      expect(asked.answer).toBeUndefined()
      const db = new Database(at.database, { readonly: true })
      const kept = JSON.stringify(db.query("select * from question").all())
      db.close()
      expect(kept).not.toContain("hunter2")
      expect(kept).not.toContain("SHOP_KEY")
    }),
  )

  it.live("leaves a choice between two keys to its chat, and writes neither down", () =>
    Effect.gen(function* () {
      const at = yield* home
      const api = yield* engine(at)
      const chat = yield* open(at, api)
      const [old, fresh] = ["ghp_", "ghp_"].map(
        (start, index) => start + String(index).repeat(4) + "aB3dE6gH9jK2mN5pQ8sT",
      )
      const card = yield* ask(api, chat.id, [field(`Is ${old} the right one for the shop?`, [old, fresh])])
      const [row] = yield* waitFor(api, 1)
      expect(row).toMatchObject({ here: false, words: "Is [REDACTED] the right one for the shop?" })
      expect(row.choices).toBeUndefined()

      yield* Effect.promise(() =>
        api.session.form.reply({ sessionID: chat.id, formID: card.id, answer: { q0: fresh } }),
      )
      yield* waitFor(api, 0)

      // Two bare passwords look like nothing: here the question says what they are.
      yield* ask(api, chat.id, [
        field("Which password should the router get?", ["plum-tree-lamp-9", "door-fish-rain-4"]),
      ])
      const [router] = yield* waitFor(api, 1)
      expect(router).toMatchObject({ here: false, words: "Which password should the router get?" })
      expect(router.choices).toBeUndefined()

      // The same for a card on For You.
      yield* Effect.promise(() =>
        api.session.update({
          sessionID: chat.id,
          metadata: {
            forYou: {
              ...{ id: "call-1", sessionID: chat.id, time: Date.now(), title: "Which one stays?", asks: true },
              choices: [{ label: fresh }, { label: "Neither" }],
            },
          },
        }),
      )
      const [stays] = (yield* waitFor(api, 2)).filter((item) => item.words === "Which one stays?")
      expect(stays.here).toBe(false)
      expect(stays.choices).toBeUndefined()

      // Words about secrets are an ordinary choice.
      yield* ask(api, chat.id, [field("How should people sign in?", ["Password", "Magic link"])])
      expect((yield* waitFor(api, 3)).find((item) => item.words === "How should people sign in?")).toMatchObject({
        here: true,
        choices: [{ label: "Password" }, { label: "Magic link" }],
      })

      const db = new Database(at.database, { readonly: true })
      const kept = JSON.stringify(db.query("select * from question").all())
      db.close()
      expect(kept).not.toMatch(/aB3dE6gH9jK2mN5pQ8sT|plum-tree|door-fish/)
    }),
  )

  it.live("leaves a yes that takes only its own answers to its chat", () =>
    Effect.gen(function* () {
      const at = yield* home
      const api = yield* engine(at)
      const chat = yield* open(at, api)
      // What a chat puts up before it uses a connector.
      const card = yield* Effect.promise(() =>
        api.session.form.create({
          sessionID: chat.id,
          title: "Use Gmail in this chat?",
          metadata: { kind: "question" },
          fields: [
            {
              key: "use",
              title: "Gmail",
              description: "Use your Gmail in this chat? It stays on for this chat only.",
              type: "string",
              required: true,
              custom: false,
              options: [
                { value: "yes", label: "Yes, in this chat" },
                { value: "no", label: "No" },
              ],
            },
          ],
        }),
      )
      const [row] = yield* waitFor(api, 1)
      expect(row).toMatchObject({ words: "Use Gmail in this chat?", here: false, ownWords: false })
      for (const words of ["Yes", "yes"])
        expect(
          yield* fails(() => api.question.answer({ questionID: row.id, revision: row.revision, answer: [words] })),
        ).toMatchObject({ _tag: "ForbiddenError" })
      expect(yield* told(api, chat.id)).toEqual([])
      const state = () => Effect.promise(() => api.session.form.get({ sessionID: chat.id, formID: card.id }))
      expect((yield* state()).state).toEqual({ status: "pending" })
      yield* Effect.promise(() =>
        api.session.form.reply({ sessionID: chat.id, formID: card.id, answer: { use: "yes" } }),
      )
      yield* waitFor(api, 0)
      const db = new Database(at.database, { readonly: true })
      expect(db.query("select * from question").all()).toEqual([])
      db.close()
    }),
  )

  it.live("refuses an answer its waiting card does not take, and leaves the question open", () =>
    Effect.gen(function* () {
      const at = yield* home
      const api = yield* engine(at)
      const chat = yield* open(at, api)
      const card = yield* Effect.promise(() =>
        api.session.form.create({
          sessionID: chat.id,
          title: "Questions",
          metadata: { kind: "question" },
          fields: [{ key: "q0", type: "string", title: "Which day?", format: "date" }],
        }),
      )
      const [row] = yield* waitFor(api, 1)
      expect(
        yield* fails(() => api.question.answer({ questionID: row.id, revision: row.revision, answer: ["Friday"] })),
      ).toMatchObject({ _tag: "InvalidRequestError" })
      expect(yield* rows(api)).toMatchObject([{ id: row.id, state: "open", revision: row.revision }])
      expect(yield* told(api, chat.id)).toEqual([])
      expect(yield* answer(api, row, "2027-01-08")).toMatchObject({ state: "done" })
      const detail = yield* Effect.promise(() => api.session.form.get({ sessionID: chat.id, formID: card.id }))
      expect(detail.state).toEqual({ status: "answered", answer: { q0: "2027-01-08" } })
    }),
  )

  it.live("keeps answers saved when their waiting card does not take them, and sends no message behind it", () =>
    Effect.gen(function* () {
      const at = yield* home
      const api = yield* engine(at)
      const chat = yield* open(at, api)
      yield* Effect.promise(() =>
        api.session.form.create({
          sessionID: chat.id,
          title: "Questions",
          metadata: { kind: "question" },
          fields: [
            { key: "q0", type: "string", title: "Which door?" },
            { key: "q1", type: "string", title: "Which wall?", required: true },
          ],
        }),
      )
      const list = yield* waitFor(api, 2)
      yield* answer(api, list.find((row) => row.words === "Which door?")!, "Blue")
      // The card needs this one, so what is left of it is not enough.
      yield* Effect.promise(() =>
        api.question.remove({ questionID: list.find((row) => row.words === "Which wall?")!.id }),
      )
      expect(yield* rows(api)).toMatchObject([{ words: "Which door?", state: "saved" }])
      expect(yield* told(api, chat.id)).toEqual([])
    }),
  )

  it.live("keeps two cards that ask the same at the same time apart", () =>
    Effect.gen(function* () {
      const at = yield* home
      const api = yield* engine(at)
      const chat = yield* open(at, api)
      const helpers = yield* Effect.promise(() =>
        Promise.all([1, 2].map(() => api.session.create({ location: { directory: at.project }, parentID: chat.id }))),
      )
      const cards = [yield* ask(api, helpers[0].id, [field("Which door?")])]
      yield* waitFor(api, 1)
      cards.push(yield* ask(api, helpers[1].id, [field("Which door?")]))
      const list = yield* waitFor(api, 2)
      for (const [index, card] of cards.entries()) {
        yield* answer(api, list.find((row) => row.group === card.id)!, `Door ${index}`)
        const detail = yield* Effect.promise(() =>
          api.session.form.get({ sessionID: helpers[index].id, formID: card.id }),
        )
        expect(detail.state).toEqual({ status: "answered", answer: { q0: `Door ${index}` } })
      }
      expect(yield* told(api, chat.id)).toEqual([])
    }),
  )

  it.live("sends a saved answer on when its card's other question is asked again on a new one", () =>
    Effect.gen(function* () {
      const at = yield* home
      const chat = yield* Effect.scoped(
        Effect.gen(function* () {
          const api = yield* engine(at)
          const chat = yield* open(at, api)
          yield* ask(api, chat.id, [field("Which door?"), field("Which wall?", ["Left", "Right"], "q1")])
          const [first] = yield* waitFor(api, 2)
          yield* answer(api, first, "Blue")
          return chat
        }),
      )
      const api = yield* engine(at)
      yield* ask(api, chat.id, [field("Which wall?", ["Left", "Right"])])
      expect(yield* waitFor(api, 1)).toMatchObject([{ words: "Which wall?", state: "open" }])
      expect(yield* told(api, chat.id)).toEqual(["> Which door?\n\nBlue"])
    }),
  )

  it.live("puts an answer that goes out late behind what was written before it", () =>
    Effect.gen(function* () {
      const at = yield* home
      const chat = yield* Effect.scoped(
        Effect.gen(function* () {
          const api = yield* engine(at)
          const chat = yield* open(at, api)
          yield* ask(api, chat.id, [field("Which door?"), field("Which wall?", ["Left", "Right"], "q1")])
          const [first] = yield* waitFor(api, 2)
          yield* answer(api, first, "Blue")
          return chat
        }),
      )
      const api = yield* engine(at)
      yield* Effect.promise(() => api.session.prompt({ sessionID: chat.id, text: "The left wall" }))
      yield* waitFor(api, 0)
      const ids = yield* Effect.promise(async () => {
        const [waiting, read] = await Promise.all([
          api.session.inbox.list({ sessionID: chat.id }),
          api.message.list({ sessionID: chat.id }),
        ])
        return new Map([
          ...read.data.flatMap((message) => (message.type === "user" ? [[message.text, message.id] as const] : [])),
          ...waiting.flatMap((item) => (item.type === "user" ? [[item.payload.text, item.id] as const] : [])),
        ])
      })
      const [wrote, sent] = ["The left wall", "> Which door?\n\nBlue"].map((text) => ids.get(text) ?? "")
      expect(wrote).toStartWith("msg_")
      expect(sent > wrote).toBe(true)
    }),
  )

  it.live("sends an answer once, when the engine ended between sending it and noting that", () =>
    Effect.gen(function* () {
      const at = yield* home
      const chat = yield* Effect.scoped(
        Effect.gen(function* () {
          const api = yield* engine(at)
          const chat = yield* open(at, api)
          yield* ask(api, chat.id, [field("Which door?")])
          yield* waitFor(api, 1)
          return chat
        }),
      )
      const db = new Database(at.database)
      db.run(
        "create trigger ended before update on question when new.state = 'done' begin select raise(abort, 'ended'); end",
      )
      yield* Effect.scoped(
        Effect.gen(function* () {
          const api = yield* engine(at)
          const [row] = yield* rows(api)
          expect(yield* answer(api, row, "Blue")).toMatchObject({ state: "saved" })
          expect(yield* told(api, chat.id)).toHaveLength(1)
        }),
      )
      db.run("drop trigger ended")
      db.close()
      const api = yield* engine(at)
      yield* waitFor(api, 0)
      expect(yield* told(api, chat.id)).toEqual(["> Which door?\n\nBlue"])
    }),
  )

  it.live("loses a chat's questions with the chat, and no others", () =>
    Effect.gen(function* () {
      const at = yield* home
      const api = yield* engine(at)
      const [chat, other] = [yield* open(at, api), yield* open(at, api)]
      yield* ask(api, chat.id, [field("Which door?")])
      yield* ask(api, other.id, [field("Which door?")])
      yield* waitFor(api, 2)
      yield* Effect.promise(() => api.session.remove({ sessionID: chat.id }))
      const [left] = yield* waitFor(api, 1)
      expect(left.sessionID).toBe(other.id)
      const db = new Database(at.database, { readonly: true })
      expect(db.query("select session_id from question").all()).toEqual([{ session_id: other.id }])
      db.close()
    }),
  )

  it.live("shows a For You card that asks, also one from before the list, and both go together", () =>
    Effect.gen(function* () {
      const at = yield* home
      const card = (sessionID: string, time: number) => ({
        forYou: {
          id: "call-1",
          sessionID,
          time,
          title: "Which door?",
          text: "Both fit the wall.",
          asks: true,
          choices: [
            { label: "The red one", detail: "Costs nothing." },
            { label: "The blue one", detail: "Ten dollars." },
          ],
        },
      })
      const chat = yield* Effect.scoped(
        Effect.gen(function* () {
          const api = yield* engine(at)
          const chat = yield* open(at, api)
          yield* Effect.promise(() => api.session.update({ sessionID: chat.id, metadata: card(chat.id, 1000) }))
          yield* waitFor(api, 1)
          return chat
        }),
      )
      const db = new Database(at.database)
      db.run("delete from question")
      db.close()

      const api = yield* engine(at)
      const [row] = yield* waitFor(api, 1)
      expect(row).toMatchObject({ words: "Which door?", why: "Both fit the wall.", advice: "The red one" })
      yield* answer(api, row, "The blue one")
      expect(yield* told(api, chat.id)).toEqual(["> Which door?\n\nThe blue one"])

      yield* Effect.promise(() => api.session.update({ sessionID: chat.id, metadata: card(chat.id, Date.now()) }))
      const [again] = yield* waitFor(api, 1)
      yield* Effect.promise(() => api.question.remove({ questionID: again.id }))
      expect(yield* rows(api)).toEqual([])
      expect((yield* Effect.promise(() => api.session.get({ sessionID: chat.id }))).metadata?.forYou).toBeUndefined()
    }),
  )

  it.live("ends what a chat asked when the person writes there, but not a card that still waits", () =>
    Effect.gen(function* () {
      const at = yield* home
      const chat = yield* Effect.scoped(
        Effect.gen(function* () {
          const api = yield* engine(at)
          const chat = yield* open(at, api)
          yield* ask(api, chat.id, [field("Which door?")])
          yield* waitFor(api, 1)
          return chat
        }),
      )
      const api = yield* engine(at)
      yield* ask(api, chat.id, [field("Which wall?")])
      yield* waitFor(api, 2)
      yield* Effect.promise(() => api.session.prompt({ sessionID: chat.id, text: "Take the red door" }))
      const [left] = yield* waitFor(api, 1)
      expect(left.words).toBe("Which wall?")
      const ended = (yield* rows(api, true)).find((row) => row.words === "Which door?")
      expect(ended?.state).toBe("done")
      expect(ended?.answer).toBeUndefined()
    }),
  )

  it.live("dismisses the card when its question is taken away, and the other way round", () =>
    Effect.gen(function* () {
      const at = yield* home
      const api = yield* engine(at)
      const chat = yield* open(at, api)
      const card = yield* ask(api, chat.id, [field("Which door?")])
      const [row] = yield* waitFor(api, 1)
      yield* Effect.promise(() => api.question.remove({ questionID: row.id }))
      const detail = yield* Effect.promise(() => api.session.form.get({ sessionID: chat.id, formID: card.id }))
      expect(detail.state).toEqual({ status: "cancelled" })

      const next = yield* ask(api, chat.id, [field("Which wall?")])
      yield* waitFor(api, 1)
      yield* Effect.promise(() => api.session.form.cancel({ sessionID: chat.id, formID: next.id }))
      yield* waitFor(api, 0)
      expect(yield* rows(api, true)).toEqual([])
    }),
  )

  it.live("keeps ten questions of the person's own, once each, over a restart", () =>
    Effect.gen(function* () {
      const at = yield* home
      const words = Array.from({ length: 10 }, (_, index) => `What does part ${index + 1} cost?`)
      yield* Effect.scoped(
        Effect.gen(function* () {
          const api = yield* engine(at)
          const saved = yield* Effect.promise(() => api.question.save({ questions: [...words, words[3], "  "] }))
          expect(saved.map((row) => row.words)).toEqual(words)
          expect(yield* fails(() => api.question.save({ questions: [" "] }))).toMatchObject({
            _tag: "InvalidRequestError",
          })
        }),
      )
      const api = yield* engine(at)
      const list = yield* rows(api)
      expect(list).toHaveLength(10)
      expect(list.every((row) => row.by === "person" && row.sessionID === undefined)).toBe(true)
      yield* Effect.promise(() => api.question.remove({ questionID: list[0].id }))
      expect(yield* rows(api)).toHaveLength(9)
    }),
  )
})
