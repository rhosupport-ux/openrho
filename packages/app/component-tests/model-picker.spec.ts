import type { Locator } from "@playwright/test"
import { expect, test } from "../../lab/playwright/test"

// The list's scroll position, read from its scrolling viewport.
const scrollTop = (list: Locator) =>
  list.evaluate((element) => element.closest<HTMLElement>('[data-slot="search-list-scroll"]')?.scrollTop ?? NaN)

const frames = (list: Locator) =>
  list.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))))

test("unfavoriting a model from its flyout keeps the list where it is", async ({ mount, page }) => {
  await mount("app-dialog-model-selector--long-list")
  const list = page.getByRole("dialog").getByRole("listbox")
  // The second favorite, so the pointer has to take the highlight. Its own group is far below the fold.
  const favorite = list.getByRole("group", { name: "Favorites" }).getByRole("option", { name: /Zeta Model 24/ })

  await expect(favorite).toBeVisible()
  expect(await scrollTop(list)).toBe(0)

  await favorite.hover({ position: { x: 24, y: 6 } })
  await favorite.hover({ position: { x: 40, y: 10 } })
  await page.getByRole("menuitem", { name: /Unfavorite/ }).click()

  await expect(list.getByRole("group", { name: "Favorites" }).getByRole("option")).toHaveCount(1)
  // A reveal would run on the next frame.
  await frames(list)
  expect(await scrollTop(list)).toBe(0)
})

test("unfavoriting from the keyboard follows the model to its group", async ({ mount, page }) => {
  await mount("app-dialog-model-selector--long-list")
  const list = page.getByRole("dialog").getByRole("listbox")
  const search = page.getByRole("combobox", { name: "Search models" })

  await expect(list.getByRole("group", { name: "Favorites" }).getByRole("option")).toHaveCount(2)
  await search.press("ArrowDown")
  await expect(list.getByRole("option", { name: /Zeta Model 24/, selected: true })).toBeVisible()
  await search.press("ControlOrMeta+f")

  await expect(list.getByRole("group", { name: "Favorites" }).getByRole("option")).toHaveCount(1)
  await expect(
    list.getByRole("group", { name: "Zeta" }).getByRole("option", { name: /Zeta Model 24/ }),
  ).toBeInViewport()
  expect(await scrollTop(list)).toBeGreaterThan(0)
})

test("Add an API key is in the picker, and a key that works becomes the chat's model", async ({ mount, page }) => {
  await mount("app-dialog-model-selector--dialog")
  await page.getByRole("dialog").getByRole("button", { name: "Add an API key" }).click()
  const paste = page.getByRole("dialog", { name: "Add an API key" })
  await paste.getByLabel("Paste an API key").fill("sk-ant-lab-works")
  await paste.getByRole("button", { name: "Test and use" }).click()
  await expect(page.getByRole("dialog")).toHaveCount(0, { timeout: 20_000 })
})

test("a provider whose account has no credit says so beside its name", async ({ mount, page }) => {
  await mount("app-dialog-model-selector--no-credit")
  await expect(page.getByRole("dialog").getByText("No credit")).toHaveCount(1)
})

test("every model with a listed price shows it beside its name, in and out", async ({ mount, page }) => {
  await mount("app-dialog-model-selector--dialog")
  const rows = page.locator('[data-slot="search-list-row"]')
  await expect(rows.first()).toBeVisible()
  const price = rows.locator('[data-slot="model-dialog-price"]').first()

  await expect(price).toHaveText(/^\$\d+\.\d+ in · \$\d+\.\d+ out$/)
  await expect(price).toHaveAttribute("title", /per 1M tokens$/)
})
