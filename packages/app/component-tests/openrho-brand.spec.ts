import { expect, test } from "../../lab/playwright/test"

test("the About page is OpenRho's: RHOBEAR's site and copyright, with the credit to OpenCode", async ({ mount }) => {
  const about = await mount("app-dialog-settings--about")

  await expect(about.getByRole("heading", { name: "OpenRho", exact: true })).toBeVisible()
  await expect(about.locator('[data-component="openrho-mark"]')).toBeVisible()
  await expect(about.getByRole("link", { name: "rhobear.ai" })).toHaveAttribute("href", "https://rhobear.ai")
  await expect(about.getByText("© RHOBEAR, a brand of Sun Sponge, LLC")).toBeVisible()
  await expect(about.getByText("Built on OpenCode by Anomaly Innovations, Inc., under the MIT License.")).toBeVisible()
  await expect(about.getByText("Third-party notices")).toBeVisible()
  // OpenCode's own credits and marks are gone.
  await expect(about.getByText(/Written by|Illustrated by|First published|© Anomaly/)).toHaveCount(0)
})

for (const width of [420, 700, 1280])
  test(`the new chat asks its question at ${width} px, with no other product's name`, async ({ mount, page }) => {
    await page.setViewportSize({ width, height: 700 })
    await mount("app-new-session-draft--main-checkout")

    await expect(page.getByRole("heading", { name: "What should we build?" })).toBeVisible()
    await expect(page.locator('[data-slot="wordmark-box"]')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })
