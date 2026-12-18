import { expect, test } from "../../lab/playwright/test"

test.describe("the sign-in card", () => {
  test.beforeEach(async ({ mount, page }) => {
    await mount("app-openrho-sign-in--fresh-install")
    await expect(page.getByRole("heading", { name: "Sign in to start" })).toBeVisible()
  })

  test("Sign in with RHOBEAR opens RHOBEAR's sign-in alone", async ({ page }) => {
    await page.getByRole("button", { name: "Sign in with RHOBEAR" }).click()
    const dialog = page.getByRole("dialog")
    // Its one method starts at once: the browser sign-in for RHOBEAR.
    await expect(dialog).toContainText("sign in to RHOBEAR")
    // Opened for RHOBEAR alone: the provider list is not one step back.
    await expect(dialog.getByText("Anthropic", { exact: true })).toHaveCount(0)
  })

  test("Use another provider opens the whole provider list", async ({ page }) => {
    await page.getByRole("button", { name: "Use another provider" }).click()
    const dialog = page.getByRole("dialog")
    await expect(dialog.getByText("Anthropic", { exact: true })).toBeVisible()
    await expect(dialog.getByText("RHOBEAR", { exact: true })).toBeVisible()
  })
})

test("a connect dialog that fails to load says so instead of doing nothing", async ({ mount, page }) => {
  // The dialog is loaded on the first click; refuse that load.
  await page.route(/providers\/connect\/dialog\.tsx/, (route) => route.abort())
  await mount("app-openrho-sign-in--fresh-install")
  await page.getByRole("button", { name: "Sign in with RHOBEAR" }).click()
  await expect(page.getByRole("alert")).toHaveText("The sign-in didn't open. Try again.")
})

test.describe("the new chat", () => {
  test("a fresh install with nothing connected asks for the RHOBEAR sign-in", async ({ mount, page }) => {
    await mount("app-new-session-draft--fresh-install")
    await expect(page.getByRole("button", { name: "Sign in with RHOBEAR" })).toBeVisible()
  })

  test("signing in with RHOBEAR takes a fresh install from the card to the new chat", async ({ mount, page }) => {
    await mount("app-new-session-draft--fresh-install-signs-in")
    await page.getByRole("button", { name: "Sign in with RHOBEAR" }).click()

    // The sign-in finishes, its connection lands in the refreshed list, and the card gives way to the chat.
    await expect(page.locator('[data-component="openrho-sign-in"]')).toHaveCount(0, { timeout: 15_000 })
    await expect(page.locator('[data-component="new-session"]')).toBeVisible()
    await expect(page.getByRole("textbox", { name: "Prompt" })).toBeVisible()
  })

  test("with a connection it is the usual new chat, no sign-in card", async ({ mount, page }) => {
    await mount("app-new-session-draft--main-checkout")
    await expect(page.locator('[data-component="new-session"]')).toBeVisible()
    await expect(page.locator('[data-component="openrho-sign-in"]')).toHaveCount(0)
  })
})

test("at phone width a fresh install with nothing connected still asks for the RHOBEAR sign-in, not a dead composer", async ({
  mount,
  page,
}) => {
  // On purpose: the card is not part of OpenRho's frame. Without it a phone-width fresh install has no way to send.
  await page.setViewportSize({ width: 390, height: 844 })
  await mount("app-new-session-draft--fresh-install")
  await expect(page.locator('[data-component="openrho-sign-in"]')).toBeVisible()
  await expect(page.getByRole("button", { name: "Sign in with RHOBEAR" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Use another provider" })).toBeVisible()
})
