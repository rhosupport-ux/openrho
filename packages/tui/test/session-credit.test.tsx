import { expect, spyOn, test } from "bun:test"
import type { SessionInfo, SessionMessageInfo } from "@opencode/client"
import * as Open from "@opencode/util/open"
import { model as fixtureModel } from "./fixture/local"
import { createAppFixture } from "./fixture/app"
import { directory, json } from "./fixture/tui-client"

const sessionInfo = {
  id: "ses_credit",
  title: "Credit",
  agent: "build",
  projectID: "proj_test",
  location: { directory },
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 0, updated: 0 },
} satisfies SessionInfo
const location = { directory, project: { id: "proj_test", directory, canonical: directory } }
const model = { providerID: "rhobear", id: "fixture" }
const image = { data: "AAAA", mime: "image/png", name: "sample.png", source: { type: "inline" as const } }
const ask = { type: "user", id: "msg_credit_question", text: "Describe this image", files: [image], time: { created: 1 } } satisfies SessionMessageInfo
const error = { type: "provider.transport", message: "Insufficient credits. See https://example.invalid/credit" }
const failed = {
  type: "assistant", id: "msg_credit_reply", agent: "build", model, error,
  time: { created: 2, completed: 3 }, content: [],
} satisfies SessionMessageInfo

let sessions = 0

async function open(messages: SessionMessageInfo[], signedIn = false) {
  const session = { ...sessionInfo, id: `${sessionInfo.id}_${++sessions}` }
  const prompts: unknown[] = []
  const setup = await createAppFixture({
    width: 110,
    height: 40,
    config: { animations: false, tabs: { mode: "off" } },
    args: { sessionID: session.id },
    fetch: async (url, request) => {
      if (url.pathname === "/api/session") return json({ data: [session], cursor: {} })
      if (url.pathname === `/api/session/${session.id}`) return json({ data: session })
      if (url.pathname === `/api/session/${session.id}/message`) return json({ data: messages.toReversed(), cursor: {} })
      if (url.pathname === `/api/session/${session.id}/inbox` || url.pathname === `/api/session/${session.id}/permission`)
        return json({ data: [] })
      if (url.pathname === "/api/agent")
        return json({ location, data: [{ id: "build", mode: "primary", hidden: false, permissions: [] }] })
      if (url.pathname === "/api/provider") return json({ location, data: [{
        id: "rhobear", integrationID: "rhobear", name: signedIn ? "RHOBEAR · $4.20 left" : "RHOBEAR",
      }] })
      if (url.pathname === "/api/integration") return json({ location, data: [{
        id: "rhobear", name: "RHOBEAR",
        connections: signedIn ? [{ type: "credential", id: "fixture-account", label: "Fixture account" }] : [],
        methods: [
          { type: "oauth", id: "google", label: "Continue with Google" },
          { type: "oauth", id: "email", label: "Email me a sign-in link" },
        ],
      }] })
      if (url.pathname === "/api/model")
        return json({ location, data: [{ ...fixtureModel(model.id), ...model, name: "Fixture Model", variants: [] }] })
      if (url.pathname === `/api/session/${session.id}/model`) {
        return new Response(null, { status: 204 })
      }
      if (url.pathname === `/api/session/${session.id}/prompt`) {
        const body = await request.json()
        prompts.push(body)
        return json({ data: {
          id: body.id, sessionID: session.id, type: "user", time: { created: 4 }, payload: { text: body.text },
        } })
      }
    },
  })
  return { setup, prompts }
}

test("RHOBEAR credit keys use the fixed buy page, preserve drafts, and retry the full prompt once", async () => {
  using browser = spyOn(Open, "openUrl").mockResolvedValue(undefined as never)
  const { setup, prompts } = await open([ask, failed])
  await using _ = setup
  await setup.waitForFrame((frame) => frame.includes("Out of credit.") && frame.includes("Try again"))
  setup.mockInput.pressKey("c")
  await setup.waitFor(() => browser.mock.calls.length === 1)
  expect(browser.mock.calls).toEqual([["https://api.rhobear.ai/buy/api"]])
  setup.mockInput.pressKey("m")
  await setup.waitForFrame((frame) => frame.includes("Fixture Model") && frame.includes("↑↓ move"))
  setup.mockInput.pressEscape()
  await setup.waitForFrame((frame) => frame.includes("Try again") && !frame.includes("↑↓ move"))
  await setup.mockInput.typeText("Draft ")
  await setup.waitFor(() => setup.renderer.currentFocusedEditor?.plainText === "Draft ")
  for (const key of ["c", "m", "r"]) setup.mockInput.pressKey(key)
  await setup.waitFor(() => setup.renderer.currentFocusedEditor?.plainText === "Draft cmr")
  expect(browser.mock.calls).toHaveLength(1)
  expect(prompts).toEqual([])
  for (const _ of "Draft cmr") setup.mockInput.pressBackspace()
  await setup.waitFor(() => setup.renderer.currentFocusedEditor?.plainText === "")
  setup.mockInput.pressKey("r")
  setup.mockInput.pressKey("r")
  await setup.waitFor(() => prompts.length > 0)
  await setup.waitForVisualIdle({ quietFrames: 3 })
  expect(prompts).toEqual([expect.objectContaining({
    text: ask.text, files: [expect.objectContaining({ name: image.name, uri: "data:image/png;base64,AAAA" })],
  })])
}, 20_000)

test("/account opens RHOBEAR sign-in choices when signed out", async () => {
  const { setup } = await open([ask])
  await using _ = setup
  await setup.waitForFrame((frame) => frame.includes(ask.text))
  await setup.mockInput.typeText("/account")
  await setup.waitForFrame((frame) => frame.includes("RHOBEAR account"))
  setup.mockInput.pressEnter()
  const frame = await setup.waitForFrame((value) => value.includes("Continue with Google"))
  expect(frame).toContain("Email me a sign-in link")
}, 20_000)

test("/account shows the balance and opens the RHOBEAR model list when signed in", async () => {
  using browser = spyOn(Open, "openUrl").mockResolvedValue(undefined as never)
  const { setup, prompts } = await open([ask], true)
  await using _ = setup
  await setup.waitForFrame((frame) => frame.includes(ask.text))
  await setup.mockInput.typeText("/account")
  await setup.waitForFrame((frame) => frame.includes("RHOBEAR account"))
  setup.mockInput.pressEnter()
  const frame = await setup.waitForFrame((value) => value.includes("Sign out of this computer"))
  expect(frame).toContain("$4.20 credit")
  expect(frame).toContain("1 model")
  const lines = frame.split("\n")
  const credit = lines.findIndex((line) => line.includes("$4.20 credit") && line.includes("Add credit"))
  await setup.mockMouse.click(lines[credit]!.indexOf("$4.20 credit") + 1, credit)
  await setup.waitFor(() => browser.mock.calls.length === 1)
  expect(browser.mock.calls).toEqual([["https://api.rhobear.ai/buy/api"]])
  const models = lines.findIndex((line) => line.includes("1 model"))
  await setup.mockMouse.click(lines[models]!.indexOf("1 model") + 1, models)
  await setup.waitForFrame((value) => value.includes("Fixture Model") && value.includes("↑↓ move"))
  expect(prompts).toEqual([])
}, 20_000)

test("a third-party credit error keeps its own message and has no billing action", async () => {
  const { setup } = await open([ask, { ...failed, model: { ...model, providerID: "fixture" } }])
  await using _ = setup
  const frame = await setup.waitForFrame((value) => value.includes("Insufficient credits"))
  expect(frame).not.toContain("Out of credit.")
  expect(frame).not.toContain("Add credit")
}, 20_000)

test("the Out of credit card keeps the buy page address when the browser cannot open", async () => {
  using browser = spyOn(Open, "openUrl").mockRejectedValue(new Error("no browser"))
  const { setup } = await open([ask, failed])
  await using _ = setup
  await setup.waitForFrame((frame) => frame.includes("Out of credit.") && frame.includes("Try again"))
  setup.mockInput.pressKey("c")
  await setup.waitFor(() => browser.mock.calls.length === 1)
  expect(browser.mock.calls).toEqual([["https://api.rhobear.ai/buy/api"]])
  const frame = await setup.waitForFrame((value) => value.includes("Could not open the browser"))
  expect(frame).toContain("https://api.rhobear.ai/buy/api")
}, 20_000)

test("/account keeps the buy page address when the browser cannot open", async () => {
  using browser = spyOn(Open, "openUrl").mockRejectedValue(new Error("no browser"))
  const { setup } = await open([ask], true)
  await using _ = setup
  await setup.waitForFrame((frame) => frame.includes(ask.text))
  await setup.mockInput.typeText("/account")
  await setup.waitForFrame((frame) => frame.includes("RHOBEAR account"))
  setup.mockInput.pressEnter()
  const frame = await setup.waitForFrame((value) => value.includes("Sign out of this computer"))
  const lines = frame.split("\n")
  const credit = lines.findIndex((line) => line.includes("$4.20 credit") && line.includes("Add credit"))
  await setup.mockMouse.click(lines[credit]!.indexOf("$4.20 credit") + 1, credit)
  await setup.waitFor(() => browser.mock.calls.length === 1)
  expect(browser.mock.calls).toEqual([["https://api.rhobear.ai/buy/api"]])
  setup.mockInput.pressEscape()
  const toast = await setup.waitForFrame((value) => value.includes("Could not open the browser"))
  expect(toast).toContain("https://api.rhobear.ai/buy/api")
}, 20_000)

test("a later user message retires actions for the failed reply", async () => {
  const { setup, prompts } = await open([ask, failed, {
    type: "user", id: "msg_credit_later", text: "A newer question", time: { created: 4 },
  }])
  await using _ = setup
  const frame = await setup.waitForFrame((value) => value.includes("A newer question") && value.includes("Out of credit."))
  expect(frame).not.toContain("Try again")
  setup.mockInput.pressKey("r")
  await setup.waitForVisualIdle({ quietFrames: 3 })
  expect(prompts).toEqual([])
}, 20_000)

test("the turn counts only successful changes and shows every file from a patch", async () => {
  const patch = (file: string) => ({
    file, status: "added", patch: `--- /dev/null\n+++ ${file}\n@@ -0,0 +1 @@\n+example\n`,
    additions: 1, deletions: 0,
  })
  const completed = {
    ...failed, error: undefined, finish: "stop",
    content: [
      { type: "tool", id: "failed_edit", name: "edit", time: { created: 2 },
        state: { status: "error", input: { path: "failed.ts" }, error: { type: "tool.execution", message: "Failed" } } },
      { type: "tool", id: "denied_edit", name: "edit", time: { created: 2 },
        state: { status: "error", input: { path: "denied.ts" }, error: { type: "tool.execution", message: "Denied" } } },
      { type: "tool", id: "completed_patch", name: "apply_patch", time: { created: 2 },
        state: { status: "completed", input: { patchText: "" }, output: {},
          metadata: { files: [patch("first.ts"), patch("second.ts"), patch("third.ts")] } } },
    ],
  } as SessionMessageInfo
  const { setup } = await open([ask, completed])
  await using _ = setup
  const frame = await setup.waitForFrame((value) => value.includes("3 actions"))
  expect(frame).toContain("3 files changed")
  const lines = frame.split("\n")
  const row = lines.findIndex((line) => line.includes("3 edits"))
  await setup.mockMouse.click(lines[row]!.indexOf("3 edits") + 1, row)
  const expanded = await setup.waitForFrame((value) => value.includes("first.ts"))
  expect(expanded).toContain("second.ts")
  expect(expanded).toContain("third.ts")
}, 20_000)
