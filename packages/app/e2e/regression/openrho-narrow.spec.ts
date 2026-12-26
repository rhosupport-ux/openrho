import { expect, test, type Page } from "@playwright/test"
import { sessionHref } from "../utils/app"
import { APP_READY_TIMEOUT } from "../utils/waits"
import { mockWorkspace } from "../utils/workspace"

const WIDTH = 390

/** Where the system draws its own window buttons, in every language: what stands under them cannot be pressed. */
const TAKEN = {
  macos: { left: 0, right: 70, bottom: 40 },
  windows: { left: WIDTH - 138, right: WIDTH, bottom: 44 },
} as const

async function open(page: Page, os: keyof typeof TAKEN, dir: "ltr" | "rtl", path?: string) {
  const id = `ses_narrow_${os}_${dir}`
  const workspace = await mockWorkspace(page, { name: "Narrow", sessions: [{ id, title: "A narrow chat" }] })
  await page.setViewportSize({ width: WIDTH, height: 844 })
  await page.goto(
    `/e2e/utils/windows-menu.html?${new URLSearchParams({ server: workspace.server, os, path: path ?? sessionHref(id, "sidecar") })}`,
  )
  await expect(page.locator('[data-component="openrho-shell"]')).toHaveAttribute("data-narrow", "", {
    timeout: APP_READY_TIMEOUT,
  })
  await page.evaluate((dir) => (document.documentElement.dir = dir), dir)
}

/** The buttons of `within` that reach under the system's own. */
const covered = (page: Page, os: keyof typeof TAKEN, within: string) =>
  page.evaluate(
    ({ taken, within }) =>
      [...document.querySelectorAll<HTMLElement>(within)]
        .flatMap((root) =>
          root.matches("button") ? [root] : [...root.querySelectorAll<HTMLElement>("button, a[href]")],
        )
        .filter((button) => button.checkVisibility({ visibilityProperty: true }))
        .map((button) => ({ button, box: button.getBoundingClientRect() }))
        .filter(({ box }) => box.width && box.left < taken.right && box.right > taken.left && box.top < taken.bottom)
        .map(
          ({ button, box }) =>
            `${button.ariaLabel ?? button.innerText} ${Math.round(box.left)}..${Math.round(box.right)}`,
        ),
    { taken: TAKEN[os], within },
  )

for (const os of ["macos", "windows"] as const)
  for (const dir of ["ltr", "rtl"] as const) {
    test(`a narrow chat on ${os}, ${dir}: nothing to press stands under the window buttons`, async ({ page }) => {
      await open(page, os, dir)
      const menu = page.locator(".openrho-menu")
      const sidebar = page.locator('[data-component="openrho-sidebar"]')
      await expect(page.getByRole("heading", { name: "A narrow chat" })).toBeVisible({ timeout: APP_READY_TIMEOUT })
      await expect(page.locator('[data-component="openrho-chat-top"] button').first()).toBeVisible()
      expect(await covered(page, os, '.openrho-menu, [data-component="openrho-chat-top"]')).toEqual([])

      // Closed, the side bar is outside the edge where reading starts.
      await expect
        .poll(() =>
          sidebar.evaluate((el) => {
            const box = el.getBoundingClientRect()

            return document.documentElement.dir === "rtl" ? box.left >= innerWidth : box.right <= 0
          }),
        )
        .toBe(true)

      await menu.click()
      await expect(sidebar).toBeInViewport({ ratio: 0.99 })
      await expect.poll(() => covered(page, os, '[data-component="openrho-sidebar"]')).toEqual([])
    })

    test(`narrow Settings on ${os}, ${dir}: the way back can be pressed`, async ({ page }) => {
      await open(page, os, dir, "/settings")
      await expect(page.locator(".settings-mobile-nav")).toBeVisible({ timeout: APP_READY_TIMEOUT })
      expect(await covered(page, os, ".settings-mobile-nav")).toEqual([])
    })
  }
