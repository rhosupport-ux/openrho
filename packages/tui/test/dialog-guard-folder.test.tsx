import { expect, test } from "bun:test"
import { createAppFixture } from "./fixture/app"
import { cardQuiet, pressTimes } from "./fixture/fixture"
import { directory, json } from "./fixture/tui-client"

// The folder question opens by itself, often while somebody types their first message.
const helper = { name: "helper", kind: "mcp", text: "bun helper.ts" }
async function open(items = [helper], height = 30) {
  const answers: { yes: boolean }[] = []
  const setup = await createAppFixture({
    width: 100,
    height,
    // The older dialogs had a filter here, where "yes" left only the yes to press Enter on.
    config: { animations: false, experimental: { "new-designs": false } },
    fetch: async (url, request) => {
      if (url.pathname !== "/api/guard/folder") return
      if (request.method === "GET")
        return json({
          data: [{ folder: directory, mark: "mark", state: "waits", items }],
        })
      answers.push(await request.json())
      return new Response(null, { status: 204 })
    },
  })
  await setup.ready
  await setup.waitForFrame((frame) => frame.includes("This folder wants to start things by itself"))
  return { setup, answers }
}

test("the question says what would start", async () => {
  const { setup } = await open()
  await using _ = setup
  const frame = await setup.waitForFrame((frame) => frame.includes("Yes, for this folder"))
  expect(frame).toContain("It would start")
  expect(frame).toContain("helper: bun helper.ts")
}, 20_000)

test("a folder that would start a lot says how many, and cannot push the answers off the screen", async () => {
  const items = Array.from({ length: 40 }, (_, index) => ({ ...helper, name: `helper-${index}` }))
  const { setup } = await open([{ ...helper, text: `one${" ".repeat(2_000)}two` }, ...items], 24)
  await using _ = setup
  const frame = await setup.waitForFrame(
    (frame) => frame.includes("Yes, for this folder") && frame.includes("There is more"),
  )
  expect(frame).toContain("It would start 41 things")
  expect(frame).toContain("helper: one two")
  expect(frame).toContain("No the chat works without it")
  // What does not fit is not silent, and can be read without walking to an answer.
  expect(frame).toContain("There is more: page down")
  expect(frame).not.toContain("helper-39")
  for (let press = 0; press < 30; press++) setup.mockInput.pressKey("\x1b[6~")
  await setup.waitForFrame((frame) => frame.includes("helper-39") && frame.includes("Yes, for this folder"))
}, 20_000)

test("typed words do not let a folder start its own things", async () => {
  const { setup, answers } = await open()
  await using _ = setup
  await cardQuiet()
  // Typing on also lets go of a yes that was chosen before.
  await pressTimes(() => setup.mockInput.pressTab(), 2)
  await setup.mockInput.typeText("yes please")
  setup.mockInput.pressEnter()
  await setup.waitForVisualIdle({ quietFrames: 3 })
  expect(answers).toEqual([])
  expect(setup.captureCharFrame()).toContain("This folder wants to start things by itself")
  await cardQuiet()
  setup.mockInput.pressEnter()
  await setup.waitFor(() => answers.length === 1)
  expect(answers).toMatchObject([{ yes: false }])
}, 20_000)

test("a folder starts its own things after Tab to the yes and Enter", async () => {
  const { setup, answers } = await open()
  await using _ = setup
  setup.mockInput.pressEnter()
  await setup.waitForVisualIdle({ quietFrames: 3 })
  expect(answers).toEqual([])
  await cardQuiet()
  await pressTimes(() => setup.mockInput.pressTab(), 2)
  setup.mockInput.pressEnter()
  await setup.waitFor(() => answers.length === 1)
  expect(answers).toMatchObject([{ yes: true }])
}, 20_000)

test.each(["up", "down"] as const)(
  "one to six times %s and Enter never lets a folder start its own things",
  async (direction) => {
    for (const times of [1, 2, 3, 6]) {
      const { setup, answers } = await open()
      await using _ = setup
      await cardQuiet()
      await pressTimes(() => setup.mockInput.pressArrow(direction), times)
      setup.mockInput.pressEnter()
      await setup.waitFor(() => answers.length === 1)
      expect(answers).toMatchObject([{ yes: false }])
    }
  },
  30_000,
)
