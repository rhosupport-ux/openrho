import { expect, test, type Page } from "@playwright/test"
import { CHAT_COMMANDS, DOORS, NO_DOOR } from "../../src/openrho/doors"
import { sessionHref } from "../utils/app"
import { mockWorkspace } from "../utils/workspace"

// OpenRho's frame hides the header that held most of the app's buttons. 2.5.10 shipped with the browser, the terminal
// and the review behind shortcuts nobody knew. These tests hold every command to a visible place, and press the ones
// that stand at the top of a chat.

const chat = { id: "ses_doors", title: "Draft the launch post" }

test.use({ viewport: { width: 1440, height: 900 } })

async function open(page: Page) {
  await mockWorkspace(page, {
    name: "Doors",
    sessions: [chat],
    // A chat with nothing in it has nothing to find, to go to or to go on from.
    pageMessages: () => ({ items: [{ id: "msg_doors", type: "user", text: "Hello", time: { created: 1 } }] }),
  })
  await page.goto(sessionHref(chat.id))
  await expect(page.getByRole("heading", { level: 1, name: chat.title })).toBeVisible()
  // The message box takes the focus as it mounts, which closes a menu opened before then.
  await expect(page.locator('[data-component="composer-editor"]')).toBeFocused()

  return page.locator('[data-component="openrho-chat-top"]')
}

test("every command the app registers has a named place on screen, or a reason for none", async ({ page }) => {
  await open(page)
  await page.keyboard.press("Control+,")
  await page.getByText("Shortcuts", { exact: true }).first().click()
  const listed = page.locator("[data-keybind-id]")
  await expect(listed.first()).toBeVisible()
  // The rows fill in as the parts of the app that bring them load.
  await expect.poll(() => listed.count()).toBeGreaterThan(40)
  const ids = await listed.evaluateAll((rows) => rows.map((row) => (row as HTMLElement).dataset.keybindId ?? ""))

  expect(ids.filter((id) => !(id in DOORS) && !(id in NO_DOOR))).toEqual([])
})

test("the panel's button opens Review, Terminal and Files as choices, and stays where it is", async ({ page }) => {
  const top = await open(page)
  const panel = page.locator("#review-panel")
  const button = top.getByRole("button", { name: "Toggle side panel", exact: true })

  await button.click()
  await expect(panel).toBeVisible()
  await expect(button).toHaveAttribute("aria-pressed", "true")

  for (const choice of ["review:open", "terminal:new", "file:open"])
    await expect(panel.locator(`[data-choice="${choice}"]`)).toBeVisible()
  await panel.locator('[data-choice="file:open"]').click()
  await expect(panel.getByRole("tab", { name: "Open file" })).toBeVisible()

  await button.click()
  await expect(panel).toBeHidden()
  // What was open last comes back.
  await button.click()
  await expect(panel.getByRole("tab", { name: "Open file" })).toBeVisible()
})

test("on New chat the panel's button makes the chat and keeps what was typed", async ({ page }) => {
  await open(page)
  await page.getByRole("button", { name: "New chat", exact: true }).first().click()
  await expect(page.locator('.or-side-door[data-door="panel"]')).toBeVisible()
  const box = page.locator('[contenteditable="true"]').locator("visible=true").first()
  await box.click()
  await page.keyboard.type("Look at this with me")
  await page.locator('.or-side-door[data-door="panel"]').click()

  await expect(page.locator('#review-panel [data-choice="file:open"]')).toBeVisible()
  await expect(box).toHaveText("Look at this with me")
  await expect(page.getByRole("heading", { level: 1, name: "What should we build?" })).toBeVisible()
})

test("the open chat's menu has what only shortcuts did before", async ({ page }) => {
  const top = await open(page)
  await top.getByRole("button", { name: "More", exact: true }).click()
  const menu = page.getByRole("menu")
  await expect(menu).toBeVisible()
  expect(CHAT_COMMANDS.length).toBeGreaterThan(2)
  await menu.getByRole("menuitem", { name: "Find in this chat" }).click()
  await expect(page.getByPlaceholder("Find...")).toBeVisible()
})
