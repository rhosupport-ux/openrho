import { expect, test, type Locator, type Page } from "@playwright/test"
import { REPLACED } from "./openrho-replaced"

/**
 * OpenRho's frame (rho #5) shows at every window wider than a phone, in place of OpenCode's desktop chrome. The cases
 * in `openrho-replaced.ts` test that chrome, which nobody can reach at those widths any more; each is skipped with why.
 * A case whose subject the frame keeps is fixed instead, never listed.
 */
const reasons = new Map<string, string>(
  Object.values(REPLACED).flatMap(({ reason, cases }) => cases.map((name) => [name, reason])),
)

/** Skips this file's cases for chrome OpenRho's frame replaces. Call once at the top of a spec file. */
export function skipWhatTheFrameReplaces() {
  test.beforeEach(({}, testInfo) => {
    const reason = reasons.get(testInfo.titlePath.join(" >> "))

    test.skip(reason !== undefined, reason)
  })
}

/** Opens a chat from OpenRho's sidebar, where OpenCode's titlebar listed it as a tab. */
export async function openChat(page: Page, title: string) {
  await page
    .locator('[data-component="openrho-sidebar"] .rb-thread-row')
    .filter({ has: page.getByText(title, { exact: true }) })
    .click()
}

/** A session's row in OpenRho's sidebar, where OpenCode's titlebar listed it as a tab. */
export function chatRow(page: Page, sessionID: string) {
  return page.locator(`[data-component="openrho-sidebar"] .rb-thread-row[data-session-id="${sessionID}"]`)
}

/** Opens the chat a session link points at from OpenRho's sidebar. */
export async function openChatAt(page: Page, href: string) {
  await chatRow(page, href.split("/session/").at(-1) ?? href).click()
}

/**
 * Narrows the window just under OpenRho's breakpoint, where OpenCode's own screens show. For flows the frame's screens
 * leave out on purpose (a new chat's worktree picker), so their substance stays tested where they still run.
 */
export async function belowTheFrame(page: Page) {
  await page.setViewportSize({ width: 760, height: 900 })
}

/**
 * Opens a step the frame shows collapsed: its card, which then shows OpenCode's own row for the step, or, for a file
 * change (OpenCode's own row, collapsed by the frame's timeline detail), the row itself.
 */
export async function openStep(part: Locator) {
  await expect(part).toBeVisible()
  const card = part.locator('[data-component="openrho-tool"] > summary')

  if (await card.count()) return card.click()
  await part.locator('[data-slot="collapsible-trigger"], [data-slot="accordion-trigger"]').first().click()
}
