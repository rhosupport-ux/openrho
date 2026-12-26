import { expect, test, type Locator, type Page } from "@playwright/test"
import { REPLACED } from "./openrho-replaced"

/**
 * OpenRho's frame (rho #5) shows at every window wider than a phone, in place of upstream's desktop chrome. The cases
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

/** Opens a chat from OpenRho's sidebar, where upstream's titlebar listed it as a tab. */
export async function openChat(page: Page, title: string) {
  await page
    .locator('[data-component="openrho-sidebar"] .rb-thread-row')
    .filter({ has: page.getByText(title, { exact: true }) })
    .click()
}

/** Opens a place (Memory, API keys, Machines) from the list behind the side bar's Places button. */
export async function openPlace(page: Page, name: string) {
  await page
    .locator('[data-component="openrho-sidebar"]')
    .getByRole("button", { name: /^Places/ })
    .click()
  await page.getByRole("dialog", { name: "Places" }).getByRole("option", { name }).click()
}

/** A session's row in OpenRho's sidebar, where upstream's titlebar listed it as a tab. */
export function chatRow(page: Page, sessionID: string) {
  return page.locator(`[data-component="openrho-sidebar"] .rb-thread-row[data-session-id="${sessionID}"]`)
}

/** Opens OpenRho's side bar in a phone-width window, where it waits outside the edge. Returns the side bar. */
export async function openSideBar(page: Page) {
  const sidebar = page.locator('[data-component="openrho-sidebar"]')
  await page.getByRole("button", { name: "Chats and pages", exact: true }).click()
  await expect(sidebar).toBeInViewport({ ratio: 0.99 })

  return sidebar
}

/** The side bar went back outside the edge of a phone-width window. */
export async function expectSideBarClosed(page: Page) {
  await expect(page.locator('[data-component="openrho-shell"][data-narrow]')).not.toHaveAttribute("data-drawer")
}

/** Opens the chat a session link points at from OpenRho's sidebar. */
export async function openChatAt(page: Page, href: string) {
  await chatRow(page, href.split("/session/").at(-1) ?? href).click()
}

/**
 * Opens a step the frame shows as one line, first the fold it is in once its turn is over. Opened, the line shows
 * OpenRho's own row for the step. Returns the step.
 */
export async function openStep(page: Page, id: string) {
  const step = page.locator(`[data-component="openrho-tool"][data-timeline-part-id="${id}"]`)
  const group = page.locator(`[data-component="openrho-steps"][data-timeline-part-ids*="${id}"]`)
  await expect(group).toBeVisible()

  if (!(await step.count())) await group.locator('[data-slot="openrho-steps-fold"]').click()
  await step.locator("> summary").click()

  return step
}

/** Opens the step in progress, which the working line at the end of the chat shows. Returns the line. */
export async function openRunningStep(page: Page) {
  const line = page.locator('[data-component="openrho-working"]')
  await line.getByRole("button").first().click()

  return line
}
