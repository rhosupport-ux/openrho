import { expect, type Locator, type Page } from "@playwright/test"
import { base64Encode } from "@opencode/util/encode"

/** Opens the side panel's "Open file" launcher tab from the strip's + menu. */
export async function openFileLauncher(panel: Locator) {
  await panel.getByRole("button", { name: "Add tab", exact: true }).click()
  await panel
    .page()
    .getByRole("menuitem", { name: /^Open file/ })
    .click()
}

/** Opens the file browser with its shortcut: it reuses the selected launcher, else opens another. */
export async function browseFiles(page: Page) {
  await page.keyboard.press("Control+Alt+P")
}

/**
 * Opens or closes the side panel with the review command's shortcut: OpenRho's frame has no session header to hold its
 * button. Mod is the platform the page reports, which a test may set to macOS.
 */
export async function toggleReview(page: Page) {
  // The command registers with the chat's screen, which OpenRho's frame titles before it mounts.
  await expect(page.locator("[data-timeline-virtual-content]")).toBeAttached()
  const mac = await page.evaluate(() => navigator.platform.startsWith("Mac"))
  await page.keyboard.press(mac ? "Meta+Shift+R" : "Control+Shift+R")
}

/** Opens the Review tab from the launcher an empty side panel lists. */
export async function openReviewLauncher(panel: Locator) {
  await panel.getByRole("button", { name: /^Review/ }).click()
}

/** The session keys whose side strips the stored layout holds, in stored order, once the app has saved them. */
export function storedStrips(page: Page) {
  return page.evaluate((): string[] => {
    const layout: { sessionTabs?: Record<string, { all: string[] }> } = JSON.parse(localStorage.getItem("opencode.global.dat:layout") ?? "{}")

    return Object.keys(layout.sessionTabs ?? {})
  })
}

/** Storage that restores the Review tab, selected, in each session's side strip, as the app writes it. */
export function reviewTabs(directory: string, ...sessions: string[]) {
  return {
    "opencode.global.dat:layout": {
      sessionTabs: Object.fromEntries(
        sessions.map((id) => [
          `local\u0000${base64Encode(directory)}/${id}`,
          { all: ["review:changes"], active: "review:changes" },
        ]),
      ),
    },
  }
}
