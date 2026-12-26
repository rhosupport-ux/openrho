import { expect, test, type Page } from "@playwright/test"
import type { OpenRhoEvent } from "@openrho/client/promise"
import { provider, sessionHref } from "../utils/app"
import { mockWorkspace, type WorkspaceInput } from "../utils/workspace"

// A new chat is started in Claude Code or Codex, where the computer has it.

const chat = { id: "ses_start_in", title: "Plan the release" }

const programs: WorkspaceInput["programs"] = [
  { id: "claude", name: "Claude Code", path: "/usr/local/bin/claude" },
  { id: "codex", name: "Codex", path: "/usr/local/bin/codex" },
]

test.use({ viewport: { width: 1440, height: 900 } })

const box = (page: Page) => page.locator('[data-component="composer-editor"]')

const who = (page: Page) => page.getByRole("button", { name: /^Agent:/ })

async function newChat(page: Page, input: Partial<WorkspaceInput>) {
  const mock = await mockWorkspace(page, { name: "StartIn", sessions: [chat], ...input })
  await page.goto(sessionHref(chat.id))
  await page.locator(".openrho-new").click()
  await expect(page.getByRole("heading", { name: "New chat", exact: true })).toBeVisible()
  await expect(who(page)).toBeVisible()

  return mock
}

test("a new chat starts in Claude Code: picked in the box, with the person's words, in the terminal beside it", async ({
  page,
}, info) => {
  const { persistentPty, push, directory } = await newChat(page, { programs })
  await who(page).click()
  await expect(page.getByRole("menuitemradio", { name: /^Codex/ })).toBeVisible()
  await page.screenshot({ path: info.outputPath("start-in-list.png") })
  await page.getByRole("menuitemradio", { name: /^Claude Code/ }).click()
  await expect(who(page)).toHaveAccessibleName("Agent: Claude Code")
  // Claude Code has its own models: OpenRho's are not offered for it.
  await expect(page.locator(".or-pill-model")).toHaveCount(0)
  await box(page).click()
  await page.keyboard.type("Fix the total")
  await page.screenshot({ path: info.outputPath("start-in-box.png") })

  const asked: string[] = []
  page.on("request", (request) => {
    if (request.method() === "POST") asked.push(new URL(request.url()).pathname)
  })
  const named = page.waitForRequest(
    (r) => r.method() === "PATCH" && /^\/api\/session\/[^/]+$/.test(new URL(r.url()).pathname),
  )
  await page.keyboard.press("Enter")
  await expect.poll(() => persistentPty.created.length).toBe(1)
  expect(persistentPty.created[0]).toMatchObject({
    command: "/usr/local/bin/claude",
    args: ["Fix the total"],
    title: "Claude Code",
  })
  const change = await named
  const written = { title: "Fix the total", metadata: { startedIn: "Claude Code" } }
  expect(change.postDataJSON()).toMatchObject(written)
  const sessionID = new URL(change.url()).pathname.split("/").at(-1)!
  // What the engine tells every window once it has written that down.
  await push([
    {
      id: "evt_start_in_named",
      created: 1,
      type: "session.renamed",
      location: { directory },
      durable: { aggregateID: sessionID, seq: 1, version: 1 },
      data: { sessionID, title: written.title },
    } satisfies Extract<OpenRhoEvent, { type: "session.renamed" }>,
    {
      id: "evt_start_in_metadata",
      created: 1,
      type: "session.metadata.updated",
      location: { directory },
      durable: { aggregateID: sessionID, seq: 2, version: 1 },
      data: { sessionID, metadata: written.metadata },
    } satisfies Extract<OpenRhoEvent, { type: "session.metadata.updated" }>,
  ])
  await expect(page.getByRole("heading", { level: 1, name: written.title })).toBeVisible()
  await expect(page.getByRole("tab", { name: "Claude Code", exact: true })).toHaveAttribute("aria-selected", "true")
  await expect(page.getByText("Claude Code is working beside this chat.")).toBeVisible()
  await expect(box(page)).toHaveText("")
  await page.screenshot({ path: info.outputPath("start-in-started.png") })
  // No model of OpenRho's was asked anything.
  expect(asked.filter((path) => path.endsWith("/prompt"))).toEqual([])
})

test("Claude Code that cannot start leaves the words in the box", async ({ page }) => {
  await newChat(page, { programs, persistentPty: { capability: false } })
  await who(page).click()
  await page.getByRole("menuitemradio", { name: /^Claude Code/ }).click()
  await box(page).click()
  await page.keyboard.type("Fix the total")
  await page.keyboard.press("Enter")
  await expect(page.getByText("Could not start Claude Code. Your words are still in the box.")).toBeVisible()
  await expect(box(page)).toHaveText("Fix the total")
})

test("picking one of OpenRho's agents again gives the models back", async ({ page }) => {
  await newChat(page, { programs })
  await who(page).click()
  await page.getByRole("menuitemradio", { name: /^Codex/ }).click()
  await expect(page.locator(".or-pill-model")).toHaveCount(0)
  await who(page).click()
  await page.getByRole("menuitemradio").first().click()
  await expect(page.locator(".or-pill-model")).toBeVisible()
})

test("a computer without other programs offers none", async ({ page }) => {
  await newChat(page, {})
  await who(page).click()
  await expect(page.getByRole("menuitem", { name: "New agent" })).toBeVisible()
  await expect(page.getByText("Or start it in another program")).toHaveCount(0)
})

test("programs found while the person types take nothing out of the box", async ({ page }) => {
  await mockWorkspace(page, { name: "StartIn", sessions: [chat], programs })
  const { promise: typing, resolve: answer } = Promise.withResolvers<void>()
  await page.route("**/api/experimental/harness/programs*", async (route) => {
    await typing
    await route.fallback()
  })
  await page.goto(sessionHref(chat.id))
  await page.locator(".openrho-new").click()
  await expect(page.getByRole("heading", { name: "New chat", exact: true })).toBeVisible()
  await box(page).click()
  await page.keyboard.type("Fix the")
  const found = page.waitForResponse("**/api/experimental/harness/programs*")
  answer()
  await page.keyboard.type(" total of the bill", { delay: 30 })
  await found
  await expect(box(page)).toHaveText("Fix the total of the bill")
  await expect(box(page)).toBeFocused()
  await who(page).click()
  await expect(page.getByRole("menuitemradio", { name: /^Claude Code/ })).toBeVisible()
})

test("private words kept for a model on this computer go to no other program", async ({ page }) => {
  const local = { id: "ollama", name: "Ollama", models: { qwen: { id: "qwen", name: "Qwen", limit: { context: 32_000 } } } }
  const own = provider()

  const { persistentPty } = await newChat(page, {
    programs,
    provider: { ...own, all: [...own.all, local], connected: [...own.connected, local.id] },
  })
  await who(page).click()
  await page.getByRole("menuitemradio", { name: /^Claude Code/ }).click()
  await box(page).click()
  await page.keyboard.type("Pay with 4111 1111 1111 1111")

  const prompted = page.waitForRequest((r) => r.method() === "POST" && r.url().endsWith("/prompt"))
  await page.keyboard.press("Enter")
  await expect(page.getByText("It will be read by Claude Code")).toBeVisible()
  await page.getByRole("button", { name: "Use a Model on This Computer" }).click()
  await prompted
  expect(persistentPty.created).toEqual([])
})
