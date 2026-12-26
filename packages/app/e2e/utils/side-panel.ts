import type { SessionMessageInfo } from "@openrho/client/promise"
import { expect, type Locator, type Page } from "@playwright/test"
import { base64Encode } from "@openrho/util/encode"

/** Opens the side panel's "Open file" launcher tab from the strip's + menu. */
export async function openFileLauncher(panel: Locator) {
  const item = panel.page().getByRole("menuitem", { name: /^Open file/ })

  // The menu closes when another part of the app joins it, which happens while the panel is just opening.
  await expect(async () => {
    if (!(await item.isVisible())) await panel.getByRole("button", { name: "Add tab", exact: true }).click()
    await item.click({ timeout: 1_000 })
  }).toPass()
}

/** Opens the file browser with its shortcut: it reuses the selected launcher, else opens another. */
export async function browseFiles(page: Page) {
  await page.keyboard.press("Control+Alt+P")
}

/**
 * Opens or closes the side panel with the review command's shortcut. Mod is the platform the page reports, which a test
 * may set to macOS.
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
    const layout: { sessionTabs?: Record<string, { all: string[] }> } = JSON.parse(
      localStorage.getItem("openrho.global.dat:layout") ?? "{}",
    )

    return Object.keys(layout.sessionTabs ?? {})
  })
}

/** Storage that restores the Review tab, selected, in each session's side strip, as the app writes it. */
export function reviewTabs(directory: string, ...sessions: string[]) {
  return {
    "openrho.global.dat:layout": {
      sessionTabs: Object.fromEntries(
        sessions.map((id) => [
          `local\u0000${base64Encode(directory)}/${id}`,
          { all: ["review:changes"], active: "review:changes" },
        ]),
      ),
    },
  }
}

/** A chat whose last answer counted: only then the message box shows how full the chat is, the door to its usage. */
export const COUNTED = [
  { id: "msg_counted_prompt", type: "user", text: "How much is in here?", time: { created: 1 } },
  {
    id: "msg_counted_reply",
    type: "assistant",
    agent: "build",
    model: { id: "test", providerID: "opencode" },
    content: [{ type: "text", text: "A little." }],
    tokens: { input: 40_000, output: 500, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 2, completed: 3 },
  },
] satisfies SessionMessageInfo[]

/** Opens the page of what a chat holds and cost, over the last line of the message box's "how full" list. */
export async function openContext(page: Page) {
  await page.getByRole("button", { name: /^This chat is \d+% full$/ }).click()
  await page.getByRole("button", { name: "What this chat holds and cost", exact: true }).click()
}
