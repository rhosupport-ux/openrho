import { expect, test } from "../../lab/playwright/test"

test.describe("the agent picker", () => {
  test.beforeEach(async ({ mount, page }) => {
    await mount("app-openrho-agent-picker--two-machines")
    await page.getByRole("button", { name: "rho on This computer" }).click()
    await expect(page.getByRole("menu")).toBeVisible()
  })

  test("the pill toggles the menu, and Escape or a click outside closes it", async ({ page }) => {
    await page.getByRole("button", { name: "rho on This computer" }).click()
    await expect(page.getByRole("menu")).toHaveCount(0)
    await page.getByRole("button", { name: "rho on This computer" }).click()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("menu")).toHaveCount(0)
    await page.getByRole("button", { name: "rho on This computer" }).click()
    await page.mouse.click(5, 5)
    await expect(page.getByRole("menu")).toHaveCount(0)
  })

  test("the current machine only closes the menu; another machine moves the chat", async ({ page }) => {
    await page.getByRole("menuitemradio", { name: /This computer/ }).click()
    await expect(page.getByRole("menu")).toHaveCount(0)
    await expect(page.getByTestId("ran")).toHaveText("nothing")
    await page.getByRole("button", { name: "rho on This computer" }).click()
    await page.getByRole("menuitemradio", { name: /Staging server/ }).click()
    await expect(page.getByTestId("ran")).toHaveText("session.location.select")
  })

  test("Add a machine opens settings", async ({ page }) => {
    await page.getByRole("menuitem").first().click()
    await expect(page.getByRole("menu")).toHaveCount(0)
    await expect(page.getByTestId("ran")).toHaveText("settings.open")
  })
})

test("a turn error outside the app's providers still shows OpenCode's card", async ({ mount, page }) => {
  await mount("app-openrho-error-card--outside-the-app")
  await expect(page.getByText("Provider blocked the response: Request declined.")).toBeVisible()
})
