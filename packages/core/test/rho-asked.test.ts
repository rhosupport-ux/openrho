import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { ASKED, AT_THE_COMPUTER } from "@openrho/schema/rho-asked"
import { askedAtTheComputer, phoneTouched } from "../src/rho/asked"
import { remoteHandler } from "../src/rho/remote"

const dirs: string[] = []
afterEach(async () => { for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true }) })

const prompt = (created = Date.now() + 5) => ({ type: "user", asked: AT_THE_COMPUTER[ASKED] as string | null, created })

/** This computer's server as the phone's requests reach it, with one chat of its own per test. */
async function phone(chat: string) {
  const home = await mkdtemp(join(tmpdir(), "rho-asked-"))
  dirs.push(home)
  const project = join(home, "project")
  await Promise.all([mkdir(project), mkdir(join(home, "tmp"))])
  const sent: Record<string, unknown>[] = []
  const api = async (path: string, init: RequestInit = {}) => {
    if (path.startsWith("/api/info")) return Response.json({ paths: { tmp: join(home, "tmp") } })
    if (path.startsWith("/api/project")) return Response.json([{ canonical: project, sandboxes: [] }])
    if (path === `/api/session/${chat}`) return Response.json({ data: { id: chat, location: { directory: project } } })
    if (path.startsWith("/api/question?")) return Response.json({ data: [{ id: "que_1", sessionID: chat }] })
    if (init.body) sent.push(JSON.parse(new TextDecoder().decode(init.body as ArrayBuffer)))
    return Response.json({ data: [] })
  }
  const handle = remoteHandler(api, async () => new Response("sessions"), { home })
  const ask = (method: string, path: string, body?: string) =>
    handle(new Request(`http://computer.relay${path}`, { method, ...(body === undefined ? {} : { body }) }))
  return { ask, sent }
}

test("a prompt typed at the computer counts; one without the mark, or anything else put in after it, does not", () => {
  expect(askedAtTheComputer("ses_plain", prompt())).toBe(true)
  expect(askedAtTheComputer("ses_plain", { ...prompt(), asked: null })).toBe(false)
  expect(askedAtTheComputer("ses_plain", { ...prompt(), asked: "phone" })).toBe(false)
  for (const type of ["synthetic", "skill", "shell"]) expect(askedAtTheComputer("ses_plain", { ...prompt(), type })).toBe(false)
  expect(askedAtTheComputer("ses_plain", undefined)).toBe(false)
})

test("a prompt from before this start does not count: what the phone did meanwhile is not known", () => {
  expect(askedAtTheComputer("ses_old", prompt(Date.now() - 3_600_000))).toBe(false)
})

test("the phone never carries the mark, however it spells it, and the rest of its prompt arrives untouched", async () => {
  const { ask, sent } = await phone("ses_mark")
  const say = (body: string) => ask("POST", "/api/session/ses_mark/prompt", body)
  await say(JSON.stringify({ text: "metadata ä", metadata: { ...AT_THE_COMPUTER, kept: 1 } }))
  await say(`{"text":"x","m\\u0065tadata":{"ai.rhobear/ask\\u0065d":"computer"}}`)
  await say(JSON.stringify({ text: `"metadata" ${ASKED}` }))
  await ask("POST", "/api/session/ses_mark/command", JSON.stringify({ command: "go", metadata: AT_THE_COMPUTER }))
  expect(sent).toEqual([
    { text: "metadata ä", metadata: { kept: 1 } },
    { text: "x", metadata: {} },
    { text: `"metadata" ${ASKED}` },
    { command: "go", metadata: {} },
  ])
})

for (const [what, method, path, body] of [
  ["approves a tool", "POST", "/permission/per_1/reply", "{}"],
  ["answers a question", "POST", "/form/frm_1/reply", "{}"],
  ["reads the chat", "GET", "/message", undefined],
] as const) {
  test(`the phone ${what} in the chat: the prompt before that no longer counts, the next one does`, async () => {
    const chat = `ses_${what.replaceAll(" ", "")}`
    const { ask } = await phone(chat)
    const before = prompt(Date.now())
    expect(askedAtTheComputer(chat, before)).toBe(true)
    await ask(method, `/api/session/${chat}${path}`, body)
    expect(askedAtTheComputer(chat, before)).toBe(false)
    expect(askedAtTheComputer("ses_another", before)).toBe(true)
    expect(askedAtTheComputer(chat, prompt(Date.now() + 1_000))).toBe(true)
  })
}

test("an answer from the list of questions counts as the phone in the chat that asked", async () => {
  const { ask } = await phone("ses_list")
  const before = prompt(Date.now())
  await ask("GET", "/api/question")
  expect(askedAtTheComputer("ses_list", before)).toBe(true)
  await ask("POST", "/api/question/que_1/answer", "{}")
  expect(askedAtTheComputer("ses_list", before)).toBe(false)
})

test("the older session protocol counts as the phone too", async () => {
  const { ask } = await phone("ses_v1")
  const before = prompt(Date.now())
  await ask("GET", "/v1/sessions/openrho:ses_v1/events")
  expect(askedAtTheComputer("ses_v1", before)).toBe(false)
})

test("only a thousand chats are remembered, the newest", () => {
  const before = prompt(Date.now())
  phoneTouched("ses_first")
  for (let i = 0; i < 1_000; i += 1) phoneTouched(`ses_many_${i}`)
  expect(askedAtTheComputer("ses_many_999", before)).toBe(false)
})
