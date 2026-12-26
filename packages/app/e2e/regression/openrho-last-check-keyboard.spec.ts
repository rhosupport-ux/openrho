import { expect, test } from "@playwright/test"
import { browseFiles } from "../utils/side-panel"
import { fileNode, openSession, openSettings } from "../utils/workspace"

// What the last check of 2.6.0 found by pressing (checker E).

test.use({ viewport: { width: 1440, height: 900 } })

const log = Array.from({ length: 3_000 }, (_, i) => `INFO request ${i} ok in ${i % 97} ms`).join("\n")

test("find in a long file looks through all of it, not only the part on screen", async ({ page }) => {
  await openSession(page, {
    name: "LongFind",
    fileList: () => [fileNode("C:/OpenRho/LongFind", "server.log")],
    fileContent: () => ({ type: "text", content: log }),
  })
  await browseFiles(page)
  await page.getByRole("treeitem", { name: "server.log", exact: true }).click()
  const first = page.locator('[data-content] [data-line="1"]')
  await expect(first).toBeVisible({ timeout: 30_000 })
  await first.click()
  await expect(page.locator('[data-content] [data-line="2901"]')).toHaveCount(0)
  await page.keyboard.press("Control+f")
  await page.getByPlaceholder("Find", { exact: true }).fill("request 2900 ")

  await expect(page.getByText("1/1", { exact: true })).toBeVisible()
  await expect(page.locator('[data-content] [data-line="2901"]')).toBeInViewport()
})

test("Tab shows where it is on the message box's buttons", async ({ page }) => {
  const { editor } = await openSession(page, { name: "PillFocus" })
  await editor.click()
  const model = page.locator('[data-pop="model"]')

  for (let i = 0; i < 6 && !(await model.evaluate((node) => node === document.activeElement)); i++)
    await page.keyboard.press("Tab")

  await expect(model).toBeFocused()
  await expect(model).not.toHaveCSS("box-shadow", "none")
})

test("the shortcut list says both jobs of Ctrl+B and shows no developer words", async ({ page }) => {
  const { settings } = await openSettings(page, { name: "Keys" })
  await settings.getByRole("tab", { name: "Shortcuts", exact: true }).click()
  await expect(settings.getByRole("heading", { name: "Keyboard shortcuts" })).toBeVisible()

  await expect(settings.getByText("Home (while a command runs: move it to the background)")).toBeVisible()
  await expect(settings.getByText(/heap snapshot/i)).toHaveCount(0)
  await expect(settings.getByText(/debug bar/i)).toHaveCount(0)
})

test("arrows move among the three ways an agent may work and pick none", async ({ page }) => {
  await openSession(page, { name: "MayDo" })
  await page.getByRole("button", { name: /^Asks before big changes|^Asks every time|^Full access/ }).first().click()
  const choices = page.getByRole("radiogroup", { name: "How freely may your AI work?" }).getByRole("radio")
  await expect(choices).toHaveCount(3)
  const picked = await choices.evaluateAll((all) => all.findIndex((one) => one.getAttribute("aria-checked") === "true"))
  await choices.nth(0).focus()

  await page.keyboard.press("ArrowRight")
  await expect(choices.nth(1)).toBeFocused()
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("ArrowDown")
  await expect(choices.nth(0)).toBeFocused()
  await page.keyboard.press("ArrowUp")
  await expect(choices.nth(2)).toBeFocused()
  await expect(choices.nth(picked)).toHaveAttribute("aria-checked", "true")
})
