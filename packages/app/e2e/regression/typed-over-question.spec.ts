import { expect, test, type Page } from "@playwright/test"
import { SERVER } from "../utils/app"
import { installSseTransport } from "../utils/sse-transport"
import { openSession } from "../utils/workspace"

// Only Tab or a click chooses an answer, only Enter or a click gives it. What a person was typing never does.
const QUIET = 900

const field = (key: string, more: { type?: string; custom?: boolean } = {}) => ({
  key,
  type: "string",
  title: key,
  description: `What about ${key}?`,
  options: [
    { value: "Yes, delete them", label: "Yes, delete them" },
    { value: "Keep them", label: "Keep them" },
    { value: "Ask later", label: "Ask later" },
  ],
  custom: true,
  ...more,
})

async function ask(
  page: Page,
  input: {
    typed?: string
    fields?: object[]
    kind?: string
    metadata?: object
    child?: boolean
    message?: object
  } = {},
) {
  const replies: unknown[] = []
  const transport = await installSseTransport(page, { server: SERVER })

  const form = {
    id: "frm_q_1",
    sessionID: input.child ? "ses_helper" : "ses_typed_question",
    title: "Old photos",
    metadata: { kind: input.kind ?? "question", ...input.metadata },
    fields: input.fields ?? [field("photos")],
  }

  let came = false

  const workspace = await openSession(page, {
    name: "Typed question",
    sessions: [
      { id: "ses_typed_question", title: "Typed question" },
      ...(input.child ? [{ id: "ses_helper", title: "Helper", parentID: "ses_typed_question" }] : []),
    ],
    pageMessages: () => ({ items: input.message ? [input.message] : [] }),
    // A helper's forms are first asked for once one of them came, so the server must know it then.
    forms: () => (input.child && came ? [form] : []),
    onFormReply: (reply) => void replies.push(reply.body),
  })

  await transport.waitForConnection()
  await workspace.editor.click()

  if (input.typed) await page.keyboard.type(input.typed, { delay: 50 })
  came = true
  void transport.send({
    id: "evt_q_1",
    created: 1700000001000,
    location: { directory: workspace.directory },
    type: "form.created",
    data: { form },
  })

  return { replies }
}

const dock = (page: Page) => page.locator('[data-component="session-question-dock"]')

const shown = (page: Page, key = "photos") => expect(dock(page).getByText(`What about ${key}?`)).toBeVisible()

const press = async (page: Page, ...keys: string[]) => {
  for (const key of keys) {
    await page.keyboard.press(key === " " ? "Space" : key)
    await page.waitForTimeout(100)
  }
}

test("a sentence under way when a question comes answers nothing and is kept", async ({ page }) => {
  const { replies } = await ask(page, { typed: "please use the big " })
  await press(page, ..."blue 2 headers", "Enter")
  await shown(page)
  await page.waitForTimeout(QUIET)
  expect(replies).toEqual([])
  const words = await dock(page).getByRole("textbox").inputValue()
  expect("blue 2 headers".endsWith(words) && words.length > 3).toBe(true)
})

for (const keys of [
  ["Enter"],
  ["1"],
  ["3"],
  ["ArrowDown"],
  ["ArrowDown", "ArrowDown"],
  ["ArrowUp"],
  ["Home"],
  ["End"],
  [" "],
  ["Tab", "ArrowDown"],
  ["Tab", " "],
  ["Tab", "Shift+Tab"],
])
  test(`after a pause ${keys.join(", ")} and Enter choose nothing`, async ({ page }) => {
    const { replies } = await ask(page, { typed: "please use the big " })
    await shown(page)
    await page.waitForTimeout(QUIET)
    await press(page, ...keys)

    if (keys[0] !== "1" && keys[0] !== "3") {
      await page.waitForTimeout(QUIET)
      await press(page, "Enter", "ControlOrMeta+Enter")
    }

    await page.waitForTimeout(400)
    expect(replies).toEqual([])
    await expect(dock(page).locator('[data-slot="question-option"][data-picked="true"]')).toHaveCount(0)
  })

test("a mouse that passes over an answer, and a click as the card comes up, choose nothing", async ({ page }) => {
  const { replies } = await ask(page)
  const answer = dock(page).getByRole("option", { name: "Yes, delete them" })
  await answer.click()
  await page.waitForTimeout(QUIET)
  const box = (await answer.boundingBox())!
  await page.mouse.move(box.x + 30, box.y + 8)
  await page.mouse.move(box.x + 60, box.y + 10)
  await press(page, "Enter")
  await page.waitForTimeout(400)
  expect(replies).toEqual([])
  await answer.click()
  await expect.poll(() => replies).toEqual([{ answer: { photos: "Yes, delete them" } }])
})

test("Tab chooses, Enter gives it, a held key does neither, and a letter lets go", async ({ page }) => {
  const { replies } = await ask(page, { fields: [field("photos", { custom: false }), field("videos")] })
  const active = dock(page).locator('[data-slot="question-option"][data-active]')
  await shown(page)
  await page.waitForTimeout(QUIET)
  await page.keyboard.down("Tab")

  for (let n = 0; n < 6; n++) await page.keyboard.down("Tab")
  await page.keyboard.up("Tab")
  await expect(active).toHaveText(/Yes, delete them/)
  await press(page, "o")
  await expect(active).toHaveCount(0)
  await page.waitForTimeout(QUIET)
  await press(page, "Tab", "Tab")
  await expect(active).toHaveText(/Keep them/)
  await page.keyboard.down("Enter")

  for (let n = 0; n < 40; n++) {
    await page.keyboard.down("Enter")
    await page.waitForTimeout(40)
  }

  await page.keyboard.up("Enter")
  await shown(page, "videos")
  await expect(active).toHaveCount(0)
  await press(page, "Enter")
  expect(replies).toEqual([])
  await press(page, "Tab", "Enter")
  await expect.poll(() => replies).toEqual([{ answer: { photos: "Keep them", videos: "Yes, delete them" } }])
})

test("several answers: Enter ticks what Tab went to, and Send is a stop of its own", async ({ page }) => {
  const { replies } = await ask(page, { fields: [field("photos", { type: "multiselect", custom: false })] })
  await shown(page)
  await page.waitForTimeout(QUIET)
  await press(page, "Tab", "Tab", "Enter")
  await expect(dock(page).locator('[data-slot="question-option"][data-picked="true"]')).toHaveCount(1)
  expect(replies).toEqual([])
  await press(page, "Tab", "Tab", "Enter")
  await expect.poll(() => replies).toEqual([{ answer: { photos: ["Keep them"] } }])
})

test("words typed in the answer's own field go with Enter", async ({ page }) => {
  const { replies } = await ask(page)
  await shown(page)
  await page.waitForTimeout(QUIET)
  await page.keyboard.type("only the 2 oldest", { delay: 30 })
  await page.keyboard.press("Enter")
  await expect.poll(() => replies).toEqual([{ answer: { photos: "only the 2 oldest" } }])
})

test("a yes and a choice that a connector presets are not chosen", async ({ page }) => {
  const { replies } = await ask(page, {
    kind: "mcp-elicitation",
    fields: [{ key: "sure", type: "boolean", title: "Delete the old photos?", default: true }],
  })

  const card = page.locator('[data-component="session-elicitation-dock"]')
  await expect(card.getByRole("switch")).not.toBeChecked()
  await page.waitForTimeout(QUIET)
  await card.getByRole("button", { name: "Submit", exact: true }).click()
  await expect.poll(() => replies).toEqual([{ answer: { sure: false } }])
})

test("a letter typed and taken back leaves nothing to send", async ({ page }) => {
  const { replies } = await ask(page)
  await shown(page)
  await page.waitForTimeout(QUIET)
  await press(page, "Tab", "g", "Backspace")
  await page.waitForTimeout(QUIET)
  await press(page, "Enter", "ControlOrMeta+Enter")
  await expect(dock(page).getByText("Answer this question to continue")).toBeVisible()
  expect(replies).toEqual([])
  await press(page, ..."keep", "Enter")
  await expect.poll(() => replies).toEqual([{ answer: { photos: "keep" } }])
})

for (const typed of ["under way", undefined])
  test(`a connector's card takes no key of the sentence ${typed ?? "that starts after it came"}`, async ({ page }) => {
    const { replies } = await ask(page, {
      typed,
      kind: "mcp-elicitation",
      fields: [
        { key: "sure", type: "boolean", title: "Delete the old photos?" },
        { key: "note", type: "string", title: "Note", default: "From the connector" },
      ],
    })

    const card = page.locator('[data-component="session-elicitation-dock"]')
    await expect(card).toBeVisible()
    await press(page, " ", "2", "y", " ", "Enter", "ControlOrMeta+Enter", "Escape")
    await page.waitForTimeout(QUIET)
    await press(page, " ", "Enter", "y", " ", "Enter", "ControlOrMeta+Enter", "Escape")
    await expect(card.getByRole("switch")).not.toBeChecked()
    await expect(card.getByRole("textbox")).toHaveValue("From the connector")
    expect(replies).toEqual([])
    await expect(card).toBeVisible()

    // Tab goes over the switch, the note and Dismiss to Submit.
    await page.waitForTimeout(QUIET)
    await press(page, "Tab", " ", "Tab", "Tab", "Tab")
    await expect(card.getByRole("button", { name: "Submit", exact: true })).toBeFocused()
    await press(page, "Enter")
    await expect.poll(() => replies).toEqual([{ answer: { sure: true, note: "From the connector" } }])
  })

test("a connector's sign-in card opens no browser for a key of the sentence", async ({ page }) => {
  const { replies } = await ask(page, {
    typed: "under way",
    kind: "mcp-elicitation",
    metadata: { connector: "Linear" },
    fields: [{ key: "url", type: "external", title: "Sign in", url: "https://example.com/sign-in" }],
  })

  const card = page.locator('[data-component="openrho-connector-sign-in"]')
  await expect(card).toBeVisible()
  const before = await card.innerText()
  await press(page, " ", "Enter", "y", " ")
  await page.waitForTimeout(QUIET)
  await press(page, " ", "Enter")
  expect(await card.innerText()).toBe(before)
  expect(page.context().pages()).toHaveLength(1)
  expect(replies).toEqual([])
})

// Set after `ask`: of two routes for one address the last one answers.
const secrets = async (page: Page) => {
  const saved: unknown[] = []
  await page.route(/\/api\/experimental\/secret/, (route) => {
    if (route.request().method() === "GET") return route.fallback()
    saved.push(route.request().postDataJSON())

    return route.fulfill({ status: 204 })
  })

  return saved
}

test("a helper's secret card takes no word of the sentence as the secret", async ({ page }) => {
  await ask(page, { typed: "under way", kind: "env-secret", metadata: { name: "MAIL_KEY" }, fields: [], child: true })
  const saved = await secrets(page)
  const card = page.locator('[data-component="session-secret-dock"]')
  const value = card.getByLabel("MAIL_KEY", { exact: true })
  await expect(card).toBeVisible()
  await press(page, ..."and so", "Enter")
  await expect(value).toHaveValue("")
  await page.waitForTimeout(QUIET)
  await press(page, ..."on", "Enter")
  await expect(value).toHaveValue("")
  expect(saved).toEqual([])

  await page.waitForTimeout(QUIET)
  await page.keyboard.press("Tab")
  await page.keyboard.type("s3cret")
  await page.keyboard.press("Enter")
  await expect.poll(() => saved).toHaveLength(1)
})

test("a secret asked for in the chat leaves the keyboard in the message box", async ({ page }) => {
  await ask(page, {
    typed: "under way",
    kind: "env-secret",
    metadata: { name: "MAIL_KEY", tool: { id: "call_secret" } },
    fields: [],
    message: {
      id: "msg_secret",
      type: "assistant",
      agent: "build",
      model: { id: "model", providerID: "provider" },
      content: [
        {
          type: "tool",
          id: "call_secret",
          name: "request_secret",
          state: { status: "running", input: { name: "MAIL_KEY" }, metadata: {} },
          time: { created: 2 },
        },
      ],
      time: { created: 2 },
    },
  })
  const saved = await secrets(page)
  const card = page.locator('[data-component="transcript-secret-card"][data-secret-state="pending"]')
  await expect(card).toBeVisible()
  await press(page, " ", ..."and so")
  const value = card.locator("input")
  await expect(value).toHaveValue("")
  await expect(page.locator('[data-component="composer-editor"]')).toHaveText("under way and so")

  await value.click()
  await page.keyboard.type("s3cret")
  await page.keyboard.press("Enter")
  await expect.poll(() => saved).toHaveLength(1)
})
