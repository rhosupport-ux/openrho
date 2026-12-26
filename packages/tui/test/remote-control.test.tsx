import { expect, test } from "bun:test"
import { createAppFixture } from "./fixture/app"
import { cardQuiet, pressTimes } from "./fixture/fixture"
import { directory, json } from "./fixture/tui-client"

const LINK = "openrho://session/ses_d52c2bf59ffeiomLH06klZdxVz?server=0123456789ab"
const session = {
  id: "ses_d52c2bf59ffeiomLH06klZdxVz",
  title: "Mine",
  agent: "build",
  projectID: "proj_test",
  location: { directory },
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 0, updated: 0 },
}
const ask = { type: "user", id: "msg_1", text: "Hello there", time: { created: 1 } }
type Chat = { open: boolean; whole: boolean; others: number; online: boolean | null; link?: string }

async function open(
  start: Chat | null,
  input: { width?: number; height?: number; newDesigns?: boolean; fails?: boolean } = {},
) {
  const state = { chat: start, asked: 0 }
  const whole: boolean[] = []
  const changes: boolean[] = []
  const sent: string[] = []
  const setup = await createAppFixture({
    width: input.width ?? 100,
    height: input.height ?? 34,
    args: { sessionID: "ses_d52c2bf59ffeiomLH06klZdxVz" },
    config: { animations: false, experimental: { "new-designs": input.newDesigns ?? false } },
    fetch: async (url, request) => {
      if (url.pathname === "/api/session/ses_d52c2bf59ffeiomLH06klZdxVz") return json({ data: session })
      if (url.pathname === "/api/session/ses_d52c2bf59ffeiomLH06klZdxVz/message")
        return json({ data: [ask], cursor: {} })
      if (url.pathname === "/api/session/ses_d52c2bf59ffeiomLH06klZdxVz/inbox") return json({ data: [] })
      if (url.pathname.endsWith("/prompt")) sent.push(await request.text())
      if (url.pathname === "/api/experimental/rhobear/remote") {
        if (request.method === "PUT") {
          const { enabled } = await request.json()
          whole.push(enabled)
          if (state.chat)
            state.chat = enabled
              ? { ...state.chat, open: true, whole: true, online: true, link: LINK }
              : { ...state.chat, open: false, whole: false, online: null, link: undefined }
        }
        return json(
          state.chat && { enabled: state.chat.whole, removed: false, machine: null, online: state.chat.online },
        )
      }
      if (url.pathname !== "/api/experimental/rhobear/remote/chat/ses_d52c2bf59ffeiomLH06klZdxVz") return
      state.asked++
      if (input.fails) return json({ error: "no" }, { status: 500 })
      if (request.method === "PUT") {
        const { open } = await request.json()
        changes.push(open)
        if (state.chat)
          state.chat = open
            ? { ...state.chat, open, online: true, link: LINK }
            : { ...state.chat, open, online: null, link: undefined }
      }
      return json(state.chat)
    },
  })
  await setup.ready
  await setup.waitForFrame((frame) => frame.includes("Hello there"))
  const type = async (words: string) => {
    await setup.mockInput.typeText(words)
    // The list of slash words closes at the space or the whole word; Enter then runs it.
    await setup.waitForVisualIdle({ quietFrames: 3 })
    setup.mockInput.pressEnter()
  }
  return { setup, state, changes, whole, sent, type }
}

const shut: Chat = { open: false, whole: false, others: 0, online: null }
const on: Chat = { open: true, whole: false, others: 0, online: true, link: LINK }

test("the card says who carries it and who can read it, and nothing is let in before Tab and Enter", async () => {
  const { setup, changes, type } = await open(shut)
  await using _ = setup
  await type("/remote-control ")
  const card = await setup.waitForFrame((frame) => frame.includes("Put this chat on your phone?"))
  expect(card).toContain("It goes through your RHOBEAR account.")
  expect(card).toContain("Our server carries it, and can read what passes.")
  expect(card).toContain("Your phone can read, write and answer here.")
  expect(card).toContain("Only this chat, and the files in its folder.")
  if (process.env.SHOW) console.log(card)
  expect(changes).toEqual([])

  // Typed words and Enter give no yes.
  await cardQuiet()
  await setup.mockInput.typeText("yes")
  await cardQuiet()
  setup.mockInput.pressEnter()
  await setup.waitForFrame((frame) => !frame.includes("Put this chat on your phone?"))
  expect(changes).toEqual([])
}, 20_000)

test.each([
  [80, 24, false],
  [80, 24, true],
])(
  "the card shows all it says and both answers at %s by %s (new designs %s)",
  async (width, height, newDesigns) => {
    const { setup, type } = await open(shut, { width, height, newDesigns })
    await using _ = setup
    await type("/remote-control ")
    const card = await setup.waitForFrame((frame) => frame.includes("Put this chat on your phone?"))
    for (const words of [
      "RHOBEAR account",
      "can read what passes",
      "Until you type /remote-control off.",
      "No it stays",
      "Yes, this chat",
    ])
      expect(card).toContain(words)
  },
  20_000,
)

test("Tab and Enter put the chat on the phone: a code, one line, and a sign that stays", async () => {
  const { setup, changes, type } = await open(shut)
  await using _ = setup
  await type("/remote-control ")
  await setup.waitForFrame((frame) => frame.includes("Put this chat on your phone?"))
  await cardQuiet()
  await pressTimes(() => setup.mockInput.pressTab(), 1)
  setup.mockInput.pressEnter()
  const code = await setup.waitForFrame((frame) => frame.includes("This chat on your phone") && frame.includes("▀"))
  expect(changes).toEqual([true])
  expect(code).toContain("Connected.")
  expect(code).toContain("/remote-control off")
  setup.mockInput.pressEscape()
  await setup.waitForFrame((frame) => !frame.includes("This chat on your phone") && frame.includes("▯ on your phone"))
}, 20_000)

test("off ends it and the sign goes; typed again while on it shows the code without asking", async () => {
  const { setup, changes, type } = await open(on)
  await using _ = setup
  await setup.waitForFrame((frame) => frame.includes("▯ on your phone"))
  await type("/remote-control ")
  await setup.waitForFrame((frame) => frame.includes("This chat on your phone"))
  setup.mockInput.pressEscape()
  await setup.waitForFrame((frame) => !frame.includes("This chat on your phone"))
  await type("/remote-control off")
  await setup.waitForFrame((frame) => frame.includes("no longer on your phone") && !frame.includes("▯ on your phone"))
  expect(changes).toEqual([false])
}, 20_000)

test("the whole computer on: off changes nothing and says what ends it", async () => {
  const { setup, changes, type } = await open({ ...on, whole: true })
  await using _ = setup
  await type("/remote-control off")
  await setup.waitForFrame((frame) => frame.includes("Still on: your phone reaches this whole"))
  expect(changes).toEqual([])
  // No sign on every chat for something the person chose for the whole computer.
  expect(setup.captureCharFrame()).not.toContain("▯")
}, 20_000)

test("signed out: it says where to sign in, asks nothing and sends nothing to the model", async () => {
  const { setup, changes, sent, type } = await open(null)
  await using _ = setup
  await type("/remote-control ")
  await setup.waitForFrame((frame) => frame.includes("Sign in to RHOBEAR first"))
  await type("/remote-control please")
  await setup.waitForFrame((frame) => frame.includes("Alone it puts this chat"))
  expect(changes).toEqual([])
  expect(sent).toEqual([])
}, 20_000)

test.each([
  [80, 24],
  [120, 36],
])(
  "the whole code fits a terminal of %s by %s",
  async (width, height) => {
    const { setup, type } = await open(on, { width, height, newDesigns: true })
    await using _ = setup
    await type("/remote-control ")
    const frame = await setup.waitForFrame((frame) => frame.includes("This chat on your phone") && frame.includes("▀"))
    const { renderUnicodeCompact } = await import("@openrho/util/qr")
    const rows = renderUnicodeCompact(LINK, { border: 1 }).split("\n")
    for (const row of rows) expect(frame).toContain(row)
    if (process.env.SHOW) console.log(frame)
  },
  20_000,
)

test("a server that answers with an error is asked once for a chat, and the chat goes on", async () => {
  const { setup, state } = await open(null, { fails: true })
  await using _ = setup
  await setup.waitForVisualIdle({ quietFrames: 3 })
  await Bun.sleep(1_500)
  expect(state.asked).toBe(1)
  expect(setup.captureCharFrame()).toContain("Hello there")
}, 20_000)

test("computer lets the whole computer in only after its own yes, and computer off ends it", async () => {
  const { setup, changes, whole, type } = await open(shut)
  await using _ = setup
  await type("/remote-control computer")
  const card = await setup.waitForFrame((frame) => frame.includes("Let your phone reach this whole computer?"))
  for (const words of [
    "Our server carries it, and can read what passes.",
    "Every chat and project here, new ones too.",
    "Until /remote-control computer off.",
    "Yes, everything here",
  ])
    expect(card).toContain(words)
  await cardQuiet()
  setup.mockInput.pressEnter()
  await setup.waitForFrame((frame) => !frame.includes("Let your phone reach"))
  expect(whole).toEqual([])

  await type("/remote-control computer")
  await setup.waitForFrame((frame) => frame.includes("Let your phone reach this whole computer?"))
  await cardQuiet()
  await pressTimes(() => setup.mockInput.pressTab(), 1)
  setup.mockInput.pressEnter()
  await setup.waitForFrame((frame) => frame.includes("Your phone reaches every chat"))
  expect(whole).toEqual([true])
  setup.mockInput.pressEscape()
  await setup.waitForFrame((frame) => !frame.includes("Your phone reaches every chat"))

  await type("/remote-control computer off")
  await setup.waitForFrame((frame) => frame.includes("no longer reaches this computer"))
  expect(whole).toEqual([true, false])
  expect(changes).toEqual([])
}, 20_000)

test("signed out, computer asks nothing and changes nothing", async () => {
  const { setup, whole, type } = await open(null)
  await using _ = setup
  await type("/remote-control computer")
  await setup.waitForFrame((frame) => frame.includes("Sign in to RHOBEAR first"))
  expect(whole).toEqual([])
}, 20_000)
