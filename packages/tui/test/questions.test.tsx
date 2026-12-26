import { expect, test } from "bun:test"
import type { QuestionListRow } from "@openrho/client/promise"
import { createAppFixture } from "./fixture/app"
import { cardQuiet, pressTimes } from "./fixture/fixture"
import { directory, json } from "./fixture/tui-client"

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

const row = (id: string, words: string, more: Partial<QuestionListRow> = {}): QuestionListRow => ({
  id,
  revision: 1,
  state: "open",
  by: "chat",
  sessionID: session.id,
  title: "The garden wall",
  words,
  multiple: false,
  ownWords: true,
  here: true,
  time: { asked: 1, changed: 1 },
  ...more,
})
const DOOR = row("que_door", "Which door?", {
  why: "The paint is ordered today.",
  advice: "Red",
  choices: [{ label: "Red", detail: "in the plans" }, { label: "Blue" }],
})

async function open(rows: QuestionListRow[], input: { width?: number; height?: number; newDesigns?: boolean } = {}) {
  const state: { rows: QuestionListRow[]; changed: boolean; slow?: Promise<void> } = { rows, changed: false }
  const answers: unknown[] = []
  const saved: string[][] = []
  const removed: string[] = []
  const setup = await createAppFixture({
    width: input.width ?? 100,
    height: input.height ?? 34,
    args: { sessionID: session.id },
    config: { animations: false, experimental: { "new-designs": input.newDesigns ?? false } },
    fetch: async (url, request) => {
      if (url.pathname === `/api/session/${session.id}`) return json({ data: session })
      if (url.pathname === `/api/session/${session.id}/message`)
        return json({ data: [{ type: "user", id: "msg_1", text: "Hello there", time: { created: 1 } }], cursor: {} })
      if (url.pathname === `/api/session/${session.id}/inbox`) return json({ data: [] })
      if (url.pathname === "/api/question" && request.method === "GET") return json({ data: state.rows })
      if (url.pathname === "/api/question") {
        const { questions } = await request.json()
        saved.push(questions)
        await state.slow
        const added = questions.map((words: string, index: number) =>
          row(`que_own${index}`, words, { by: "person", sessionID: undefined }),
        )
        state.rows = [...state.rows, ...added]
        return json({ data: added })
      }
      const id = /^\/api\/question\/([^/]+)/.exec(url.pathname)?.[1]
      if (!id) return
      if (request.method === "DELETE") {
        removed.push(id)
        state.rows = state.rows.filter((item) => item.id !== id)
        return new Response(null, { status: 204 })
      }
      const body = await request.json()
      const now = state.rows.find((item) => item.id === id)!
      if (state.changed) {
        state.changed = false
        const other = { ...now, revision: now.revision + 1, words: "Which red door?" }
        state.rows = state.rows.map((item) => (item.id === id ? other : item))
        return json({ _tag: "QuestionChangedError", question: other, message: "It changed." }, { status: 409 })
      }
      answers.push({ id, ...body })
      const more = state.rows.some(
        (item) => item.id !== id && item.group && item.group === now.group && item.state === "open",
      )
      const next: QuestionListRow = { ...now, answer: body.answer, state: more ? "saved" : "done", revision: 2 }
      state.rows = state.rows.map((item) => (item.id === id ? next : item))
      return json({ data: next })
    },
  })
  await setup.ready
  await setup.waitForFrame((frame) => frame.includes("Hello there"))
  const type = async (words: string) => {
    await setup.mockInput.typeText(words)
    await setup.waitForVisualIdle({ quietFrames: 3 })
    setup.mockInput.pressEnter()
  }
  /** Walks on `steps` answers, from the harmless first one or from where the last press was, and gives that one. */
  const choose = async (steps: number) => {
    await cardQuiet()
    await pressTimes(() => setup.mockInput.pressTab(), steps)
    setup.mockInput.pressEnter()
  }
  return { setup, state, answers, saved, removed, type, choose }
}

const show = (frame: string) => {
  if (process.env.SHOW) console.log(frame)
  return frame
}

test("the sign counts what waits, and typed words or Enter give no answer", async () => {
  const { setup, answers, type } = await open([DOOR, row("que_wall", "Which wall?")])
  await using _ = setup
  await setup.waitForFrame((frame) => frame.includes("? 2 questions wait"))
  await type("/questions ")
  const list = show(await setup.waitForFrame((frame) => frame.includes("Waiting for you")))
  expect(list).toContain("Which door?")
  expect(list).toContain("Which wall?")
  setup.mockInput.pressEnter()
  const card = show(await setup.waitForFrame((frame) => frame.includes("The paint is ordered today.")))
  expect(card).toContain("Leave it open")
  expect(card).toContain("recommended")
  await cardQuiet()
  await setup.mockInput.typeText("red")
  await cardQuiet()
  setup.mockInput.pressEnter()
  await setup.waitForFrame((frame) => frame.includes("Waiting for you"))
  expect(answers).toEqual([])
}, 20_000)

test.each([
  [80, 24, false],
  [80, 24, true],
])(
  "a question shows its words, its reason and its answers at %s by %s (new designs %s)",
  async (width, height, newDesigns) => {
    const { setup, type } = await open([DOOR], { width, height, newDesigns })
    await using _ = setup
    await type("/questions ")
    await setup.waitForFrame((frame) => frame.includes("Waiting for you"))
    setup.mockInput.pressEnter()
    const card = show(await setup.waitForFrame((frame) => frame.includes("The paint is ordered today.")))
    for (const words of ["Which door?", "Leave it open", "Red", "Blue", "In my own words"])
      expect(card).toContain(words)
  },
  20_000,
)

test("Tab and Enter give an answer, to the revision that was on the screen", async () => {
  const { setup, answers, type, choose } = await open([DOOR])
  await using _ = setup
  await type("/questions ")
  await setup.waitForFrame((frame) => frame.includes("Waiting for you"))
  setup.mockInput.pressEnter()
  await setup.waitForFrame((frame) => frame.includes("The paint is ordered today."))
  await choose(2)
  await setup.waitForFrame((frame) => frame.includes("Your answer is in its chat."))
  expect(answers).toEqual([{ id: "que_door", revision: 1, answer: ["Blue"] }])
  await setup.waitForFrame((frame) => !frame.includes("question waits"))
}, 20_000)

test("a question that changed meanwhile is shown as it is now, and nothing is sent", async () => {
  const { setup, state, answers, type, choose } = await open([DOOR])
  await using _ = setup
  await type("/questions ")
  await setup.waitForFrame((frame) => frame.includes("Waiting for you"))
  setup.mockInput.pressEnter()
  await setup.waitForFrame((frame) => frame.includes("The paint is ordered today."))
  state.changed = true
  await choose(1)
  await setup.waitForFrame((frame) => frame.includes("Which red door?") && frame.includes("changed while you looked"))
  expect(answers).toEqual([])
}, 20_000)

test.each([false, true])(
  "a long question leaves its answers on a small screen, and its end is one page away (new designs %s)",
  async (newDesigns) => {
    const words = [
      ...Array.from(
        { length: 14 },
        (_, at) => `Point ${at + 1}: the wall can stay as it is or be made new this spring.`,
      ),
      "Which one do you take?",
    ].join("\n")
    const { setup, answers, type, choose } = await open(
      [row("que_long", words, { choices: [{ label: "Red" }, { label: "Blue" }] })],
      { width: 80, height: 24, newDesigns },
    )
    await using _ = setup
    await type("/questions ")
    await setup.waitForFrame((frame) => frame.includes("Search questions"))
    setup.mockInput.pressEnter()
    const card = show(await setup.waitForFrame((frame) => frame.includes("There is more: page down")))
    for (const seen of ["Point 1:", "Leave it open", "Red", "Blue"]) expect(card).toContain(seen)
    for (let page = 0; page < 5; page++) setup.mockInput.pressKey("\x1b[6~")
    expect(await setup.waitForFrame((frame) => frame.includes("Which one do you take?"))).toContain("Blue")
    await choose(2)
    await setup.waitForFrame((frame) => frame.includes("Your answer is in its chat."))
    expect(answers).toEqual([{ id: "que_long", revision: 1, answer: ["Blue"] }])
  },
  20_000,
)

test.each([false, true])(
  "own words on a long question are on the screen while they are typed (new designs %s)",
  async (newDesigns) => {
    const words = [
      ...Array.from(
        { length: 14 },
        (_, at) => `Point ${at + 1}: the wall can stay as it is or be made new this spring.`,
      ),
      "Which one do you take?",
    ].join("\n")
    const { setup, answers, type, choose } = await open([row("que_long", words, { choices: [{ label: "Red" }] })], {
      width: 80,
      height: 18,
      newDesigns,
    })
    await using _ = setup
    await type("/questions ")
    await setup.waitForFrame((frame) => frame.includes("Search questions"))
    setup.mockInput.pressEnter()
    await setup.waitForFrame((frame) => frame.includes("Leave it open"))
    await choose(2)
    await setup.waitForFrame((frame) => !frame.includes("Leave it open"))
    await setup.mockInput.typeText("Keep the old one")
    const box = show(await setup.waitForFrame((frame) => frame.includes("Keep the old one")))
    // Which question it is still stands above, in one row.
    expect(box).toContain("Point 1: the wall")
    expect(box).not.toContain("Point 2")
    setup.mockInput.pressEnter()
    await setup.waitForFrame((frame) => frame.includes("Your answer is in its chat."))
    expect(answers).toEqual([{ id: "que_long", revision: 1, answer: ["Keep the old one"] }])
  },
  20_000,
)

test("two questions of one card: the second follows, and the first says what it waits for", async () => {
  const { setup, answers, type, choose } = await open([
    { ...DOOR, group: "frm_1" },
    row("que_wall", "Which wall?", { group: "frm_1", choices: [{ label: "Left" }] }),
  ])
  await using _ = setup
  await type("/questions ")
  await setup.waitForFrame((frame) => frame.includes("Waiting for you"))
  setup.mockInput.pressEnter()
  await setup.waitForFrame((frame) => frame.includes("Its chat goes on when 1 more question is answered."))
  await choose(1)
  await setup.waitForFrame((frame) => frame.includes("Which wall?") && frame.includes("Left"))
  await choose(1)
  await setup.waitForFrame((frame) => frame.includes("Your answer is in its chat."))
  expect(answers).toHaveLength(2)
}, 20_000)

test("several are ticked first and sent together", async () => {
  const { setup, answers, type, choose } = await open([
    row("que_plants", "Which plants?", { multiple: true, choices: [{ label: "Roses" }, { label: "Ivy" }] }),
  ])
  await using _ = setup
  await type("/questions ")
  await setup.waitForFrame((frame) => frame.includes("Waiting for you"))
  setup.mockInput.pressEnter()
  await setup.waitForFrame((frame) => frame.includes("[ ] Roses"))
  await choose(1)
  await setup.waitForFrame((frame) => frame.includes("[x] Roses"))
  await choose(1)
  await setup.waitForFrame((frame) => frame.includes("[x] Ivy") && frame.includes("Send the 2 chosen"))
  expect(answers).toEqual([])
  await choose(1)
  await setup.waitForFrame((frame) => frame.includes("Your answer is in its chat."))
  expect(answers).toEqual([{ id: "que_plants", revision: 1, answer: ["Roses", "Ivy"] }])
}, 20_000)

test("own words go as they were written", async () => {
  const { setup, answers, type, choose } = await open([DOOR])
  await using _ = setup
  await type("/questions ")
  await setup.waitForFrame((frame) => frame.includes("Waiting for you"))
  setup.mockInput.pressEnter()
  await setup.waitForFrame((frame) => frame.includes("The paint is ordered today."))
  await choose(3)
  await setup.waitForFrame((frame) => frame.includes("Your answer") && !frame.includes("Leave it open"))
  await setup.mockInput.typeText("Green, like the fence")
  await setup.waitForVisualIdle({ quietFrames: 3 })
  setup.mockInput.pressEnter()
  await setup.waitForFrame((frame) => frame.includes("Your answer is in its chat."))
  expect(answers).toEqual([{ id: "que_door", revision: 1, answer: ["Green, like the fence"] }])
}, 20_000)

test("own words are kept when the question changed while they were written", async () => {
  const { setup, state, answers, type, choose } = await open([DOOR])
  await using _ = setup
  await type("/questions ")
  await setup.waitForFrame((frame) => frame.includes("Waiting for you"))
  setup.mockInput.pressEnter()
  await setup.waitForFrame((frame) => frame.includes("The paint is ordered today."))
  await choose(3)
  await setup.waitForFrame((frame) => frame.includes("Your answer") && !frame.includes("Leave it open"))
  state.changed = true
  await type("Green, like the fence")
  await setup.waitForFrame((frame) => frame.includes("Which red door?") && frame.includes("Leave it open"))
  expect(show(await setup.waitForFrame((frame) => frame.includes("Green, like the fence")))).toContain(
    "In my own words",
  )
  expect(answers).toEqual([])
  await choose(3)
  await setup.waitForFrame((frame) => frame.includes("Green, like the fence") && !frame.includes("Leave it open"))
  await setup.waitForVisualIdle({ quietFrames: 3 })
  setup.mockInput.pressEnter()
  await setup.waitForFrame((frame) => frame.includes("Your answer is in its chat."))
  expect(answers).toEqual([{ id: "que_door", revision: 2, answer: ["Green, like the fence"] }])
}, 20_000)

test("a saved answer with several shows its own words, and sends them once", async () => {
  const { setup, answers, type, choose } = await open([
    row("que_plants", "Which plants?", {
      multiple: true,
      state: "saved",
      group: "frm_1",
      choices: [{ label: "Roses" }, { label: "Ivy" }],
      answer: ["Roses", "Only at the back"],
    }),
    row("que_wall", "Which wall?", { group: "frm_1" }),
  ])
  await using _ = setup
  await type("/questions ")
  await setup.waitForFrame((frame) => frame.includes("Waiting for you"))
  setup.mockInput.pressEnter()
  const card = show(await setup.waitForFrame((frame) => frame.includes("[x] Roses")))
  expect(card).toContain("Send the 1 chosen and your words")
  await choose(2)
  await setup.waitForFrame((frame) => frame.includes("Send the 2 chosen and your words"))
  await choose(1)
  await setup.waitForFrame((frame) => frame.includes("Which wall?") && frame.includes("Leave it open"))
  expect(answers).toEqual([{ id: "que_plants", revision: 1, answer: ["Roses", "Ivy", "Only at the back"] }])
}, 20_000)

test("a second Enter while the first is on its way saves nothing twice", async () => {
  const { setup, state, saved, type } = await open([])
  await using _ = setup
  const slow = Promise.withResolvers<void>()
  state.slow = slow.promise
  await type("/questions add")
  await setup.waitForFrame((frame) => frame.includes("One line is one question"))
  await type("Who paints it?")
  await setup.waitForFrame((frame) => frame.includes("Saving"))
  setup.mockInput.pressEnter()
  setup.mockInput.pressEnter()
  await setup.waitForVisualIdle({ quietFrames: 3 })
  slow.resolve()
  await setup.waitForFrame((frame) => frame.includes("no answer yet"))
  expect(saved).toEqual([["Who paints it?"]])
}, 20_000)

test("a search keeps what waits above an answered one with the same words", async () => {
  const { setup, type } = await open([row("que_old", "Which door?", { state: "done", answer: ["Red"] }), DOOR])
  await using _ = setup
  await type("/questions ")
  await setup.waitForFrame((frame) => frame.includes("Waiting for you"))
  await setup.mockInput.typeText("door")
  const list = show(await setup.waitForFrame((frame) => !frame.includes("Write your own questions")))
  expect(list.indexOf("Waiting for you")).toBeLessThan(list.indexOf("Done"))
  await setup.waitForVisualIdle({ quietFrames: 3 })
  setup.mockInput.pressEnter()
  await setup.waitForFrame((frame) => frame.includes("The paint is ordered today."))
}, 20_000)

test("Ask again, pressed twice, asks once", async () => {
  const { setup, state, saved, type, choose } = await open([
    row("que_cost", "What does it cost?", {
      by: "person",
      state: "done",
      sessionID: undefined,
      answer: ["About $400"],
    }),
  ])
  await using _ = setup
  const slow = Promise.withResolvers<void>()
  state.slow = slow.promise
  await type("/questions ")
  await setup.waitForFrame((frame) => frame.includes("Write your own questions"))
  setup.mockInput.pressArrow("down")
  await setup.waitForVisualIdle({ quietFrames: 3 })
  setup.mockInput.pressEnter()
  await setup.waitForFrame((frame) => frame.includes("Answer: About $400"))
  await choose(1)
  await setup.waitFor(() => saved.length > 0)
  await cardQuiet()
  setup.mockInput.pressEnter()
  await setup.waitForVisualIdle({ quietFrames: 3 })
  slow.resolve()
  await setup.waitForFrame((frame) => frame.includes("no answer yet"))
  expect(saved).toEqual([["What does it cost?"]])
}, 20_000)

test("what only its chat may take shows the way there and no answer", async () => {
  const { setup, type } = await open([row("que_pay", "Pay $10?", { here: false, ownWords: false })])
  await using _ = setup
  await type("/questions ")
  await setup.waitForFrame((frame) => frame.includes("Waiting for you"))
  setup.mockInput.pressEnter()
  const card = show(await setup.waitForFrame((frame) => frame.includes("This one is answered in its chat.")))
  expect(card).toContain("Open the chat")
  expect(card).not.toContain("In my own words")
  expect(card).not.toContain("Go on without an answer")
}, 20_000)

test("words behind it are saved as the person's own; add takes many lines", async () => {
  const { setup, saved, type } = await open([])
  await using _ = setup
  await type("/questions What does the wall cost?")
  await setup.waitForFrame((frame) => frame.includes("Saved 1 question."))
  expect(saved).toEqual([["What does the wall cost?"]])
  await type("/questions add")
  await setup.waitForFrame((frame) => frame.includes("One line is one question"))
  await setup.mockInput.typeText("1. Who paints it?")
  setup.mockInput.pressKey("j", { ctrl: true })
  await setup.mockInput.typeText("2. When?")
  await setup.waitForVisualIdle({ quietFrames: 3 })
  setup.mockInput.pressEnter()
  const list = show(await setup.waitForFrame((frame) => frame.includes("no answer yet")))
  expect(saved[1]).toEqual(["Who paints it?", "When?"])
  expect(list).toContain("Who paints it?")
}, 20_000)

test("a done one stands with its answer, and can be asked again", async () => {
  const { setup, saved, type, choose } = await open([
    row("que_cost", "What does it cost?", {
      by: "person",
      state: "done",
      sessionID: undefined,
      answer: ["About $400"],
      answeredBy: { sessionID: session.id, title: "Mine" },
    }),
  ])
  await using _ = setup
  await type("/questions ")
  const list = show(await setup.waitForFrame((frame) => frame.includes("Write your own questions")))
  expect(list).toContain("About $400")
  expect(list).not.toContain("question waits")
  setup.mockInput.pressArrow("down")
  await setup.waitForVisualIdle({ quietFrames: 3 })
  setup.mockInput.pressEnter()
  await setup.waitForFrame((frame) => frame.includes("Answer: About $400"))
  await choose(1)
  await setup.waitForFrame((frame) => frame.includes("no answer yet"))
  expect(saved).toEqual([["What does it cost?"]])
}, 20_000)
