import { expect, test } from "../../lab/playwright/test"

test("the About page is OpenRho's: RHOBEAR's site and copyright, with the credit to upstream", async ({ mount }) => {
  const about = await mount("app-dialog-settings--about")

  await expect(about.getByRole("heading", { name: "OpenRho", exact: true })).toBeVisible()
  await expect(about.locator('[data-component="openrho-mark"]')).toBeVisible()
  await expect(about.getByRole("link", { name: "rhobear.ai" })).toHaveAttribute("href", "https://rhobear.ai")
  await expect(about.getByText("© RHOBEAR, a brand of Sun Sponge, LLC")).toBeVisible()
  await expect(about.getByText("Built on OpenCode by Anomaly Innovations, Inc., under the MIT License.")).toBeVisible()
  await expect(about.getByText("Third-party notices")).toBeVisible()
  // OpenRho's own credits and marks are gone.
  await expect(about.getByText(/Written by|Illustrated by|First published|© Anomaly/)).toHaveCount(0)
})

for (const width of [780, 1280])
  test(`the new chat asks its question at ${width} px, with no other product's name`, async ({ mount, page }) => {
    await page.setViewportSize({ width, height: 700 })
    await mount("app-new-session-draft--in-the-open-rho-frame")

    await expect(page.getByRole("heading", { name: "What shall we do first?" })).toBeVisible()
    await expect(page.locator('[data-slot="wordmark-box"]')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })

// Ink on a light ground, silver on a dark one: one drawn sign, turned over at night (index.css).
for (const [theme, ink] of [
  ["light", "none"],
  ["dark", "invert(0.9)"],
] as const)
  test(`the large mark in the ${theme} scheme is inked for it`, async ({ mount, page }) => {
    const screen = await mount("app-connect-to-server--pairing-link", { globals: { theme } })
    const shown = screen.locator('[data-component="openrho-mark"]:visible')

    await expect(shown).toHaveCount(1)
    await expect(shown).toHaveAttribute("src", /rb-sign/)
    await expect(shown).toHaveCSS("filter", ink)
    await page.screenshot({ path: `component-tests/test-results/mark-${theme}.png` })
  })
