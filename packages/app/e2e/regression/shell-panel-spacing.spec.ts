import { ALL_CHATS } from "../../src/openrho/home-start"
import { expect, test, type Page } from "@playwright/test"
import { fixture, installStressSessionTabs, mockStressTimeline } from "../utils/session-fixture"
import { sessionHref, draftHref } from "../utils/app"
import { openWithDirection } from "../utils/direction"
import { skipWhatTheFrameReplaces } from "../utils/openrho-frame"

skipWhatTheFrameReplaces()

for (const direction of ["ltr", "rtl"] as const) {
  for (const screen of [
    { name: "home", href: () => ALL_CHATS, panel: (page: Page) => page.locator('[data-slot="home-panel"]') },
    {
      name: "new-session",
      href: () => draftHref("shell-spacing-draft"),
      panel: (page: Page) => page.locator('[data-component="new-session"]'),
    },
    {
      name: "session",
      href: () => sessionHref(fixture.targetID),
      panel: (page: Page) => page.locator('[data-slot="session-chat-panel"]'),
    },
    { name: "settings", href: () => "/settings", panel: (page: Page) => page.getByTestId("settings-screen") },
  ]) {
    test(`${screen.name} fills the chat area at every width in ${direction}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await mockStressTimeline(page)

      if (screen.name === "new-session") await installStressSessionTabs(page, { draftID: "shell-spacing-draft" })
      await openWithDirection(page, screen.href(), direction)
      await expect(page.locator("html")).toHaveAttribute("dir", direction)

      const panel = screen.panel(page)

      await expect(panel).toBeVisible()
      // OpenRho's frame has no gutter around the panel, in a phone-width window or a wider one.
      for (const width of [390, 768]) {
      await page.setViewportSize({ width, height: 900 })
      await expect(page.locator('[data-component="openrho-shell"]')).toBeVisible()
      await expect(panel).toHaveCSS("--shell-inline-inset", "0px")
      await expect(panel).toHaveCSS("--shell-top-inset", "0px")
      await expect
        .poll(async () => {
          const bounds = await panel.boundingBox()
          const main = await page.getByRole("main").boundingBox()
          // A chat, a new one too, sits under the frame's top bar; the other screens start at the top of the chat area.
          const top = page.locator(".rb-chat-status")
          const bar = (await top.count()) ? await top.boundingBox() : null

          return (
            bounds &&
            main && {
              x: bounds.x - main.x,
              y: bounds.y - main.y - (bar?.height ?? 0),
              width: main.width - bounds.width,
            }
          )
        })
        .toEqual({ x: 0, y: 0, width: 0 })
      }
    })
  }
}

test("a wide window shows OpenRho's sidebar beside the open chat; a phone-width one keeps the frame and puts it outside the edge", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await mockStressTimeline(page)
  await page.goto(sessionHref(fixture.targetID))

  const sidebar = page.locator('[data-component="openrho-sidebar"]')
  const top = page.locator('[data-component="openrho-chat-top"]')
  const titlebar = page.locator('[data-slot="titlebar-v2"]')
  const title = "Example Game: sample jump movement & sample physics analysis"

  await expect(sidebar).toHaveCount(1)
  await expect(top).toContainText(title)
  await expect(titlebar).toBeHidden()

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(sidebar).toHaveCount(1)
  await expect(sidebar).toBeHidden()
  await expect(top).toContainText(title)
  await expect(titlebar).toBeHidden()

  // Back across the breakpoint: one sidebar again, still on the chat that was open.
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(sidebar).toHaveCount(1)
  await expect(top).toContainText(title)
  await expect(titlebar).toBeHidden()
})
