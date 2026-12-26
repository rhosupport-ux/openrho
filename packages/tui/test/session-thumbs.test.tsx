import { expect, test } from "bun:test"
import type { SessionInfo, SessionMessageInfo } from "@openrho/client"
import { againText, thumbAnswer } from "../src/routes/session/thumbs"
import { createAppFixture } from "./fixture/app"
import { model as fixtureModel } from "./fixture/local"
import { directory, json } from "./fixture/tui-client"

const location = { directory, project: { id: "proj_test", directory, canonical: directory } }
let sessions = 0

async function open(input: { provider?: string; signedIn?: boolean; width?: number } = {}) {
  const model = { providerID: input.provider ?? "rhobear", id: "fixture" }
  const session = {
    id: `ses_thumbs_${++sessions}`,
    title: "Shelves",
    agent: "build",
    projectID: "proj_test",
    location: { directory },
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 0, updated: 0 },
  } satisfies SessionInfo
  const messages = [
    { type: "user", id: "msg_1", text: "How many shelves?", time: { created: 1 } },
    {
      type: "assistant",
      id: `msg_2_${sessions}`,
      agent: "build",
      model,
      time: { created: 2, completed: 3000 },
      finish: "stop",
      content: [{ type: "text", text: "There are nine shelves.\nI counted twice." }],
    },
  ] satisfies SessionMessageInfo[]
  const feedback: unknown[] = []
  const prompts: { text: string }[] = []
  const setup = await createAppFixture({
    width: input.width ?? 110,
    height: 40,
    config: { animations: false, tabs: { mode: "off" } },
    args: { sessionID: session.id },
    fetch: async (url, request) => {
      if (url.pathname === "/api/experimental/rhobear/feedback") {
        feedback.push(await request.json())
        return json({ sent: true })
      }
      if (url.pathname === "/api/session") return json({ data: [session], cursor: {} })
      if (url.pathname === `/api/session/${session.id}`) return json({ data: session })
      if (url.pathname === `/api/session/${session.id}/message`)
        return json({ data: messages.toReversed(), cursor: {} })
      if (
        url.pathname === `/api/session/${session.id}/inbox` ||
        url.pathname === `/api/session/${session.id}/permission`
      )
        return json({ data: [] })
      if (url.pathname === `/api/session/${session.id}/prompt`) {
        const body = await request.json()
        prompts.push(body)
        return json({
          data: {
            id: "inb_1",
            sessionID: session.id,
            type: "user",
            time: { created: 4 },
            payload: { text: body.text },
          },
        })
      }
      if (url.pathname === "/api/agent")
        return json({ location, data: [{ id: "build", mode: "primary", hidden: false, permissions: [] }] })
      if (url.pathname === "/api/provider")
        return json({ location, data: [{ id: model.providerID, integrationID: model.providerID, name: "Maker" }] })
      if (url.pathname === "/api/integration")
        return json({
          location,
          data: [
            {
              id: "rhobear",
              name: "RHOBEAR",
              connections:
                input.signedIn === false
                  ? []
                  : [{ type: "credential", id: "fixture-account", label: "Fixture account" }],
              methods: [],
            },
          ],
        })
      if (url.pathname === "/api/model")
        return json({ location, data: [{ ...fixtureModel(model.id), ...model, name: "Fixture Model", variants: [] }] })
    },
  })
  await setup.waitForFrame((frame) => frame.includes("I counted twice.") && frame.includes("● Done"))
  const command = async (name: string) => {
    await setup.mockInput.typeText(`/${name}`)
    await setup.waitForFrame((frame) => frame.includes(name === "good" ? "Good answer" : "Bad answer"))
    setup.mockInput.pressEnter()
  }
  /** Walks down to a row of the second page and presses Enter on it. */
  const choose = async (title: string) => {
    await setup.waitForFrame((frame) => frame.includes("Just keep the thumb"))
    const rows = ["Just keep the thumb", "Try again", "Send to RHOBEAR", "Send to RHOBEAR with the answer"]
    for (const _ of rows.slice(0, rows.indexOf(title))) setup.mockInput.pressArrow("down")
    await setup.waitForVisualIdle()
    setup.mockInput.pressEnter()
  }
  return { setup, feedback, prompts, command, choose, [Symbol.asyncDispose]: () => setup[Symbol.asyncDispose]() }
}

test("Good under an answer is one press; a second one takes it back", async () => {
  await using app = await open()
  const lines = app.setup.captureCharFrame().split("\n")
  const y = lines.findIndex((line) => line.includes("Good  Bad"))
  expect(y).toBeGreaterThan(-1)
  const x = Array.from(lines[y]!).join("").indexOf("Good")
  await app.setup.mockMouse.click(x + 1, y)
  await app.setup.waitForFrame((frame) => frame.includes("goes to RHOBEAR"))
  await app.setup.waitFor(() => app.feedback.length === 1)
  await app.setup.mockMouse.click(x + 1, y)
  await app.setup.waitFor(() => app.feedback.length === 2)
  expect(app.feedback).toEqual([
    { model: "fixture", thumb: "up" },
    { model: "fixture", thumb: null },
  ])
}, 20_000)

test("/bad asks why; nothing written goes out unless that is chosen, and never the answer by itself", async () => {
  await using app = await open()
  await app.command("bad")
  await app.setup.waitForFrame((frame) => frame.includes("What was wrong? (optional)"))
  await app.setup.mockInput.typeText("There are ten")
  app.setup.mockInput.pressEnter()
  await app.choose("Just keep the thumb")
  await app.setup.waitForFrame((frame) => !frame.includes("Just keep the thumb"))
  expect(app.feedback).toEqual([{ model: "fixture", thumb: "down" }])

  await app.command("bad")
  await app.setup.waitForFrame((frame) => frame.includes("What was wrong? (optional)"))
  await app.setup.mockInput.typeText("There are ten")
  app.setup.mockInput.pressEnter()
  await app.choose("Send to RHOBEAR")
  await app.setup.waitForFrame((frame) => frame.includes("Sent. Thank you."))
  expect(app.feedback.slice(1)).toEqual([{ model: "fixture", text: "There are ten" }])
  expect(app.prompts).toEqual([])
}, 20_000)

test("Try again writes to the chat which answer is meant and what was wrong", async () => {
  await using app = await open()
  await app.command("bad")
  await app.setup.waitForFrame((frame) => frame.includes("What was wrong? (optional)"))
  await app.setup.mockInput.typeText("There are ten")
  app.setup.mockInput.pressEnter()
  await app.choose("Try again")
  await app.setup.waitFor(() => app.prompts.length === 1)
  expect(app.prompts[0]!.text).toBe("Please try that answer again.\n\n> There are nine shelves.\n\nThere are ten")
}, 20_000)

test.each([
  { name: "another maker's model", provider: "other", signedIn: true },
  { name: "our model, signed out", provider: "rhobear", signedIn: false },
])(
  "$name: the thumb stays on this computer and there is nothing to send",
  async (input) => {
    await using app = await open(input)
    await app.command("bad")
    const card = await app.setup.waitForFrame((frame) => frame.includes("stays on this computer"))
    expect(card).not.toContain("is sent only if")
    await app.setup.mockInput.typeText("Wrong")
    app.setup.mockInput.pressEnter()
    const frame = await app.setup.waitForFrame((frame) => frame.includes("Just keep the thumb"))
    expect(frame).toContain("Try again")
    expect(frame).not.toContain("Send to RHOBEAR")
    expect(app.feedback).toEqual([])
  },
  20_000,
)

test("a narrow terminal leaves the thumbs out of the row", async () => {
  await using app = await open({ width: 34 })
  expect(app.setup.captureCharFrame()).not.toContain("Good  Bad")
}, 20_000)

test("an answer without words has no thumbs, and only its first line is quoted, cut at 200", () => {
  const message = {
    type: "assistant",
    id: "msg_1",
    agent: "build",
    model: { providerID: "rhobear", id: "fixture" },
    time: { created: 1, completed: 2 },
    content: [],
  } satisfies SessionMessageInfo
  expect(thumbAnswer("ses_1", message)).toBeUndefined()
  const long = thumbAnswer("ses_1", { ...message, content: [{ type: "text", text: `${"a".repeat(300)}\nmore` }] })!
  expect(againText(long, "  ")).toBe(`Please try that answer again.\n\n> ${"a".repeat(200)}`)
})
