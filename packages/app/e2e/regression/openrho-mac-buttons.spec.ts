import { expect, test } from "@playwright/test"
import { mockWorkspace } from "../utils/workspace"

// OpenRho hides OpenCode's titlebar, which macOS' close, minimize and zoom buttons were centred on. They belong on the
// line of OpenRho's own mark, inside the window.
test("macOS' window buttons sit on the line of OpenRho's mark, at every width", async ({ page }) => {
  const mock = await mockWorkspace(page, { name: "MacButtons", sessions: [] })
  await page.setViewportSize({ width: 1000, height: 660 })
  await page.goto(`/e2e/utils/windows-menu.html?${new URLSearchParams({ server: mock.server, os: "macos" })}`)
  const mark = page.locator(".openrho-side-top .openrho-lockup")
  await expect(mark).toBeVisible()
  const centre = await mark.evaluate((element) => {
    const box = element.getBoundingClientRect()

    return box.top + box.height / 2
  })
  const buttons = page.getByRole("status", { name: "Traffic lights" })
  // The buttons are 14 points tall.
  await expect(buttons).toHaveText(JSON.stringify({ x: 14, y: centre - 7 }))

  // Under the side bar's width the old titlebar shows, and the buttons go with it; back again they return.
  await page.setViewportSize({ width: 700, height: 660 })
  await expect(buttons).not.toHaveText(JSON.stringify({ x: 14, y: centre - 7 }))
  await page.setViewportSize({ width: 1000, height: 660 })
  await expect(buttons).toHaveText(JSON.stringify({ x: 14, y: centre - 7 }))
})

for (const zoom of [1, 0.75, 0.5])
  test(`macOS' window buttons stay clear of OpenRho's mark at ${zoom * 100}% zoom`, async ({ page }) => {
    const mock = await mockWorkspace(page, { name: "MacButtons", sessions: [] })
    await page.setViewportSize({ width: Math.round(1000 / zoom), height: Math.round(660 / zoom) })
    await page.goto(
      `/e2e/utils/windows-menu.html?${new URLSearchParams({ server: mock.server, os: "macos", zoom: `${zoom}` })}`,
    )
    const box = await page.locator(".openrho-side-top .openrho-lockup").boundingBox()
    const search = await page.locator(".openrho-side-top").getByRole("button", { name: "Search chats" }).boundingBox()
    // macOS draws the buttons at their own size: 74 points from the window's edge, more of the page's pixels when it is small.
    expect(box!.x * zoom).toBeGreaterThan(74)
    expect(search!.x).toBeGreaterThanOrEqual(box!.x + box!.width)
    expect(search!.x + search!.width).toBeLessThanOrEqual(264)
  })
