import { expect, test } from "../../lab/playwright/test"
import type { Page } from "@playwright/test"

const side = (page: Page) => page.locator('[data-component="openrho-sidebar"]')

const button = (page: Page) => side(page).getByRole("button", { name: /^Places/ })

const menu = (page: Page) => page.getByRole("dialog", { name: "Places" })

const find = (page: Page) => menu(page).getByRole("combobox", { name: "Find a place" })

const names = (page: Page) => menu(page).locator(".openrho-places-name")

test.describe("the places", () => {
  test.beforeEach(async ({ mount }) => {
    await mount("app-openrho-frame--sidebar-and-top-bar")
  })

  // The corner at the bottom left with agents, servers and skills is gone; the Marketplace stands in front.
  test("the Marketplace stands under New chat, over the chats, and the corner is gone", async ({ page }) => {
    await expect(side(page).getByRole("button", { name: "Memory" })).toHaveCount(0)

    const [make, market, places, chat] = await Promise.all(
      [
        side(page).getByRole("button", { name: "New chat" }),
        side(page).getByRole("button", { name: "Marketplace" }),
        button(page),
        side(page).getByRole("button", { name: /^Fix the login page/ }),
      ].map((part) => part.boundingBox()),
    )

    expect(market!.y).toBeGreaterThan(make!.y)
    expect(places!.y).toBeGreaterThan(market!.y)
    expect(chat!.y).toBeGreaterThan(places!.y)
    await side(page).getByRole("button", { name: "Marketplace" }).click()
    await expect(page.getByTestId("ran")).toHaveText("panel front")
  })

  test("the button opens all of them, the Marketplace first, ready to type in", async ({ page }) => {
    await button(page).click()
    await expect(find(page)).toBeFocused()
    await expect(names(page)).toHaveText([
      "Marketplace",
      "Agents",
      "Skills",
      "Memory",
      "Automations",
      "Tools",
      "Machines",
      "Terminals",
      "Pull requests",
      "Rooms",
      "Questions",
      "API keys",
      "Running",
      // Then the rooms of Tools, each one press away.
      "Imagine",
      "ShapeRho 3D",
      "Voice",
      "Search",
      "Vision",
      "Computer use",
    ])
    await expect(menu(page).getByRole("option", { name: "Marketplace" })).toHaveAttribute("aria-selected", "true")
    await button(page).click()
    await expect(menu(page)).toHaveCount(0)
  })

  test("by keys alone: open, type, go; Escape brings the keys back to the button", async ({ page }) => {
    await button(page).focus()
    await page.keyboard.press("Enter")
    await expect(find(page)).toBeFocused()
    await page.keyboard.press("ArrowDown")
    await expect(menu(page).getByRole("option", { name: "Agents" })).toHaveAttribute("aria-selected", "true")
    await page.keyboard.type("key")
    await expect(names(page)).toHaveText(["API keys"])
    await page.keyboard.press("Enter")
    await expect(page.getByTestId("ran")).toHaveText("panel keys")
    await expect(menu(page)).toHaveCount(0)

    await button(page).press("Enter")
    // What was typed the last time is gone.
    await expect(names(page)).toHaveCount(19)
    await page.keyboard.type("zzz")
    await expect(menu(page)).toContainText("No results found")
    await page.keyboard.press("Escape")
    await expect(menu(page)).toHaveCount(0)
    await expect(button(page)).toBeFocused()
  })
})

test("a right click on empty space opens the same list at the pointer; elsewhere the menu that was there stays", async ({
  mount,
  page,
}) => {
  await mount("app-openrho-panels--questions")
  // What opened, and whether the system's own menu was held back.
  await page.evaluate(() =>
    window.addEventListener("contextmenu", (event) => {
      document.body.dataset.held = String(event.defaultPrevented)
    }),
  )
  const box = (await side(page).locator(".openrho-chats").boundingBox())!
  const at = { x: box.x + box.width / 2, y: box.y + box.height - 40 }

  await page.mouse.click(at.x, at.y, { button: "right" })
  await expect(menu(page)).toBeVisible()
  await expect(find(page)).toBeFocused()
  const opened = (await menu(page).boundingBox())!
  expect(Math.abs(opened.x - at.x)).toBeLessThan(12)
  await expect(page.locator("body")).toHaveAttribute("data-held", "true")
  await page.keyboard.press("Escape")
  await expect(menu(page)).toHaveCount(0)

  await side(page).getByRole("button", { name: "Marketplace" }).click({ button: "right" })
  await expect(page.locator("body")).toHaveAttribute("data-held", "false")
  await expect(menu(page)).toHaveCount(0)
})

test("what waits for the person stands on the button and beside its place", async ({ mount, page }) => {
  await page.addInitScript(() => {
    const ask = (id: string) => ({
      id,
      revision: 1,
      state: "open",
      by: "chat",
      sessionID: "ses_lab",
      title: "The garden wall",
      words: "Brick or stone?",
      multiple: false,
      ownWords: true,
      here: true,
      time: { created: Date.now(), updated: Date.now() },
    })

    Object.assign(window, { openrhoQuestions: { rows: [ask("one"), ask("two")], sent: [] } })
  })
  await mount("app-openrho-panels--questions")
  await expect(button(page)).toHaveText("Places2")
  await button(page).click()
  const place = menu(page).getByRole("option", { name: /^Questions/ })
  await expect(place).toHaveText("Questions2")
  await expect(place).toHaveAttribute("aria-current", "page")
})
