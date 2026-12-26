import { expect, test, type Page } from "@playwright/test"
import { assistantMessage, setupTimeline, textPart, userMessage } from "../utils/timeline"
import { sessionHref } from "../utils/app"
import { openPlace, openSideBar } from "../utils/openrho-frame"
import { mockWorkspace } from "../utils/workspace"

const menu = (page: Page) => page.getByRole("dialog", { name: "Places" })

const chat = [userMessage(), assistantMessage([textPart("prt_words", "The page is warm now, and it runs.")])]

test("a right click beside the words of a chat opens the places there; on the words it does not", async ({ page }) => {
  await setupTimeline(page, { viewport: { width: 1440, height: 900 }, messages: chat })
  await page.route(/\/api\/experimental\/terminals$/, (route) => route.fulfill({ json: { data: [] } }))
  const words = page.getByText("The page is warm now, and it runs.")
  await expect(words).toBeVisible()

  await words.click({ button: "right" })
  await expect(menu(page)).toHaveCount(0)
  await page.getByRole("textbox").first().click({ button: "right" })
  await expect(menu(page)).toHaveCount(0)
  // A chat keeps its own menu.
  await page.locator('[data-component="openrho-sidebar"] .rb-thread-row').first().click({ button: "right" })
  await expect(page.getByRole("menu")).toBeVisible()
  await expect(menu(page)).toHaveCount(0)
  await page.keyboard.press("Escape")

  await page.mouse.click(700, 560, { button: "right" })
  await expect(menu(page)).toBeVisible()
  const box = (await menu(page).boundingBox())!
  expect(Math.abs(box.x - 700)).toBeLessThan(12)
  await page.keyboard.type("term")
  await page.keyboard.press("Enter")
  await expect(menu(page)).toHaveCount(0)
  await expect(page).toHaveURL(/\/terminals/)
})

test("near an edge the list stays in the window, and a low window scrolls it", async ({ page }) => {
  await setupTimeline(page, { viewport: { width: 1000, height: 460 }, messages: chat })
  await expect(page.getByText("The page is warm now, and it runs.")).toBeVisible()
  await page
    .locator('[data-component="openrho-sidebar"]')
    .getByRole("button", { name: /^Places/ })
    .click()
  await expect(menu(page)).toBeInViewport({ ratio: 1 })
  await page.keyboard.press("End")
  // The rooms of Tools come after the places, Computer use last.
  await expect(menu(page).getByRole("option", { name: "Computer use" })).toBeInViewport({ ratio: 0.9 })
})

test.describe("in a window as wide as a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test("the button stands in the side bar, and a place opens over the chat", async ({ page }) => {
    await setupTimeline(page, { viewport: { width: 390, height: 844 }, messages: chat })
    const side = await openSideBar(page)
    await side.getByRole("button", { name: /^Places/ }).tap()
    await expect(menu(page)).toBeInViewport({ ratio: 1 })
    await menu(page).getByRole("option", { name: "Memory" }).tap()
    await expect(page.locator('[data-component="openrho-panel"]')).toBeVisible()
    await expect(side).not.toBeInViewport()
  })
})

for (const scheme of ["light", "dark"] as const)
  test(`the places are black and white, with silver under the pointer (${scheme})`, async ({ page }, info) => {
    await page.emulateMedia({ colorScheme: scheme })
    await page.addInitScript((value) => {
      localStorage.setItem("openrho-color-scheme", value)
      localStorage.setItem("openrho-color-scheme", value)
    }, scheme)
    await setupTimeline(page, { viewport: { width: 1440, height: 900 }, messages: chat })
    await expect(page.getByText("The page is warm now, and it runs.")).toBeVisible()
    const silver = scheme === "light" ? "rgb(236, 238, 241)" : "rgb(93, 98, 107)"
    const market = page.locator('[data-component="openrho-sidebar"]').getByRole("button", { name: "Marketplace" })
    await market.hover()
    expect(await market.evaluate((row) => getComputedStyle(row).backgroundImage)).toContain(silver)
    await page.screenshot({ path: info.outputPath(`market-${scheme}.png`) })
    await page.mouse.click(640, 330, { button: "right" })
    const row = menu(page).getByRole("option", { name: "Agents" })
    await row.hover()
    await expect(row).toHaveAttribute("data-active", "")
    expect(await row.evaluate((item) => getComputedStyle(item).backgroundImage)).toContain(silver)
    await page.screenshot({ path: info.outputPath(`menu-${scheme}.png`) })
    await page.keyboard.press("Escape")
    await openPlace(page, "Skills")
    await expect(page.locator('[data-component="openrho-panel"]')).toBeVisible()
  })

test("a chat of one line keeps its state and its three dots apart", async ({ page }) => {
  await mockWorkspace(page, { name: "OneLine", sessions: [{ id: "ses_one_line", title: "Garden shed plans" }] })
  await page.goto(sessionHref("ses_one_line"))
  const row = page.locator(".openrho-chat-row").filter({ hasText: "Garden shed plans" })
  await row.hover()

  const [line, dots, state] = await Promise.all(
    [row, row.locator(".openrho-chat-dots"), row.locator(".rb-chat-state")].map((part) => part.boundingBox()),
  )

  expect(state!.width).toBeGreaterThan(10)
  expect(state!.x + state!.width).toBeLessThanOrEqual(dots!.x + 1)
  expect(dots!.y).toBeGreaterThanOrEqual(line!.y - 2)
  expect(dots!.y + dots!.height).toBeLessThanOrEqual(line!.y + line!.height + 2)
})
