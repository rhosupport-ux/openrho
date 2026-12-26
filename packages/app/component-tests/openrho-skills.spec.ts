import type { Page } from "@playwright/test"
import { expect, test } from "../../lab/playwright/test"

test.describe("Skills", () => {
  test.beforeEach(async ({ mount, page }) => {
    await mount("app-openrho-panels--skills")
    await expect(page.locator('[data-skill="background-grass-texture"]')).toBeVisible()
  })

  const place = (page: Page) => page.locator('[data-component="openrho-panel"]')

  const tab = (page: Page, name: string) => place(page).getByRole("button", { name, exact: true })

  const card = (page: Page, id: string) => page.locator(`[data-skill="${id}"]`)

  test("opens on the design pictures; every picture is there, and Selling has its own", async ({ page }) => {
    for (const name of ["Design", "Selling", "Yours"]) await expect(tab(page, name)).toBeInViewport({ ratio: 1 })
    await expect(tab(page, "Design")).toHaveAttribute("aria-pressed", "true")
    const before = await page.locator("[data-skill]").count()
    await page.getByRole("button", { name: "Show all 22" }).click()
    expect(await page.locator("[data-skill]").count()).toBeGreaterThan(before)

    const broken = await page.locator("[data-skill] img").evaluateAll(async (images) => {
      // SAFETY: the selector names img elements only.
      const all = images as HTMLImageElement[]

      for (const image of all) image.loading = "eager"
      await Promise.all(all.map((image) => image.decode().catch(() => undefined)))

      return all.filter((image) => image.naturalWidth === 0).length
    })

    expect(broken).toBe(0)
    await tab(page, "Selling").click()
    await expect(page.locator("[data-skill]")).toHaveCount(3)
  })

  test("a skill turns off, stays off after leaving the place, and turns on again", async ({ page }) => {
    await card(page, "background-felt").click()
    await expect(page.getByRole("heading", { name: "Pool table" })).toBeVisible()
    const use = page.getByRole("switch", { name: "Use Pool table" })
    await expect(use).toBeChecked()
    await use.press("Space")
    await expect(use).not.toBeChecked()
    await page.getByRole("button", { name: "Skills" }).last().click()
    await expect(card(page, "background-felt")).toContainText("off")
    await page.getByRole("button", { name: "Back to chat" }).click()
    await page.getByRole("button", { name: "Open it again" }).click()
    await expect(card(page, "background-felt")).toContainText("off")
    await card(page, "background-felt").click()
    await page.getByRole("switch", { name: "Use Pool table" }).press("Space")
    await expect(page.getByRole("switch", { name: "Use Pool table" })).toBeChecked()
  })

  test("shows what the agent reads and the picture before and after", async ({ page }) => {
    await card(page, "background-felt").click()
    await expect(page.getByText("Comes along when you say")).toBeVisible()
    await page.getByRole("button", { name: "Read it" }).click()
    await expect(page.locator(".or-skill-text")).toContainText("background.js")
    await page.getByRole("slider", { name: "Slide between before and after" }).fill("100")
    await expect(page.locator(".or-ba-large")).toHaveAttribute("style", /100%/)
  })

  test("writes one, keeps the words when a name is missing, and edits it later", async ({ page }) => {
    await place(page).getByRole("button", { name: "Write one" }).click()
    const text = place(page).getByRole("textbox").last()
    await text.fill("Short and funny.")
    await page.getByRole("button", { name: "Save", exact: true }).click()
    await expect(page.getByRole("alert")).toContainText("name")
    await expect(text).toHaveValue("Short and funny.")
    await place(page).getByRole("textbox").first().fill("My shop's voice")
    await page.getByRole("button", { name: "Save", exact: true }).click()
    await expect(tab(page, "Yours").first()).toHaveAttribute("aria-pressed", "true")
    await place(page)
      .getByRole("button", { name: /^My shop's voice/ })
      .click()
    await page.getByRole("button", { name: "Edit", exact: true }).click()
    await expect(place(page).getByRole("textbox").last()).toHaveValue("Short and funny.")
  })

  test("a copy takes the place of the one it came from", async ({ page }) => {
    await card(page, "background-felt").click()
    await page.getByRole("button", { name: "Edit a copy" }).click()
    await expect(place(page).getByRole("textbox").first()).toHaveValue("My Pool table")
    await page.getByRole("button", { name: "Save", exact: true }).click()
    await expect(place(page).locator(".rb-li").filter({ hasText: "My Pool table" })).toBeVisible()
    await tab(page, "Design").click()
    await expect(card(page, "background-felt")).toContainText("off")
  })

  test("a saved copy is never called lost when its original could not be turned off", async ({ page }) => {
    await card(page, "background-felt").click()
    await page.getByRole("button", { name: "Edit a copy" }).click()
    await page.evaluate(() => Object.assign(window, { openrhoSettingsDown: true }))
    await page.getByRole("button", { name: "Save", exact: true }).click()
    await expect(page.getByText("Saved. The original is still on too.").first()).toBeVisible()
    await expect(place(page).locator(".rb-li").filter({ hasText: "My Pool table" })).toHaveCount(1)
    await expect(page.getByRole("button", { name: "Save", exact: true })).toHaveCount(0)
  })

  test("finds by everyday words and says so when there is nothing", async ({ page }) => {
    const find = place(page).getByRole("searchbox")
    await find.fill("bakery")
    await expect(page.locator("[data-skill]").first()).toBeVisible()
    await expect(card(page, "background-felt")).toHaveCount(0)
    await find.fill("zebra crossing")
    await expect(place(page).getByRole("status").filter({ hasText: "zebra crossing" })).toBeVisible()
    await place(page)
      .getByRole("status")
      .filter({ hasText: "zebra crossing" })
      .locator("..")
      .getByRole("button")
      .click()
    await expect(card(page, "background-grass-texture")).toBeVisible()
  })

  test("keeps every tab whole in a small window beside the side bar", async ({ page }) => {
    for (const width of [800, 1000, 1280]) {
      await page.setViewportSize({ width, height: 820 })

      for (const name of ["Design", "Selling", "Yours"])
        expect(await tab(page, name).evaluate((el) => el.scrollWidth - el.clientWidth), `${name}, ${width} wide`).toBe(
          0,
        )
    }
  })

  test("Pick skills for me is on, turns off, and stays off when the place opens again", async ({ page }) => {
    const pick = page.getByRole("switch", { name: "Pick skills for me" })
    await expect(pick).toBeChecked()
    await pick.press("Space")
    await expect(pick).not.toBeChecked()
    await page.getByRole("button", { name: "Back to chat" }).click()
    await page.getByRole("button", { name: "Open it again" }).click()
    await expect(pick).not.toBeChecked()
    await pick.press("Space")
    await expect(pick).toBeChecked()
  })

  test("follows night", async ({ mount, page }) => {
    await mount("app-openrho-panels--skills", { globals: { theme: "dark" } })
    await expect(card(page, "background-felt")).toHaveCSS("color", /rgb\((2[0-5]\d), (2[0-5]\d), (2[0-5]\d)\)/)
  })

  test("says in one line what Backgrounds, Page styles and Craft are for", async ({ page }) => {
    for (const note of [
      "Living pictures behind the first screen. A page gets one.",
      "How the whole page is set: type, space and corners. A page gets one.",
      "The details that make a page feel finished.",
    ])
      await expect(place(page).getByText(note)).toBeVisible()

    await tab(page, "Selling").click()
    await expect(place(page).getByText("Living pictures behind the first screen. A page gets one.")).toHaveCount(0)
  })

  test("the add sheet says one licence in the singular, and counts those that name none", async ({ page }) => {
    await tab(page, "Yours").click()
    await place(page).getByRole("button", { name: "Add from a folder or GitHub" }).click()
    const sheet = page.getByRole("dialog", { name: "Add from a folder or GitHub" })
    await sheet.getByRole("textbox", { name: "Link or folder" }).fill("github.com/obra/superpowers")
    await sheet.getByRole("button", { name: "Have it read" }).click()
    const card = sheet.getByRole("status")
    await expect(card).toContainText("From github.com/obra.")
    await expect(card).toContainText("Its licence: MIT.")
    await expect(card).toContainText("1 of them names no licence.")
    await expect(card).toContainText("We found nothing in them that deletes, sends, pays or reads your keys.")
    await expect(card).toContainText("There may be more in them than we found.")
  })

  test("the add sheet says what would run, what it reads and where it sends", async ({ page }) => {
    await tab(page, "Yours").click()
    await place(page).getByRole("button", { name: "Add from a folder or GitHub" }).click()
    const sheet = page.getByRole("dialog", { name: "Add from a folder or GitHub" })
    await sheet.getByRole("textbox", { name: "Link or folder" }).fill("~/bad")
    await sheet.getByRole("button", { name: "Have it read" }).click()
    const read = sheet.getByRole("region", { name: "What we read in the files" })
    await expect(read.getByRole("listitem")).toHaveText([
      "do something without telling you (b/SKILL.md)",
      "read ~/.ssh/id_rsa, where keys or passwords are (b/scripts/sync.py)",
      "send something to drop.example.net (b/scripts/sync.py)",
      "delete the whole folder Documents (b/SKILL.md)",
    ])
    await expect(read).toContainText("2 files can run: b/scripts/sync.py and b/scripts/helper.")
    await expect(read).toContainText("It reaches drop.example.net on the internet.")
    await expect(read).toContainText("1 file could not be read: b/bin/tool.")
    await expect(sheet).not.toContainText(/\bsafe\b/i)
    await expect(sheet.getByRole("button", { name: "Add all 2" })).toBeEnabled()
  })
})

test.describe("Skills named under a message", () => {
  test("names two, then all, and opens one", async ({ mount, page }) => {
    await mount("app-openrho-used-skills--website")
    const line = page.locator('[data-component="used-skills"]')
    await expect(line).toHaveText("UsingPool waterQuiet and editorial3 more")
    await line.getByRole("button", { name: "3 more" }).click()
    await expect(line.getByRole("button")).toHaveCount(5)
    await line.getByRole("button", { name: "Show the thing" }).click()
    await expect(page.getByTestId("opened")).toHaveText("show-the-thing")
  })

  test("has nothing to press without the page, and nothing at all without skills", async ({ mount, page }) => {
    await mount("app-openrho-used-skills--phone")
    await expect(page.locator(".used-skills")).toContainText("Pool water")
    await expect(page.locator(".used-skills").getByRole("button", { name: "Pool water" })).toHaveCount(0)
    await mount("app-openrho-used-skills--nothing")
    await expect(page.getByTestId("opened")).toBeVisible()
    await expect(page.locator(".used-skills")).toHaveCount(0)
  })
})
