import { expect, test } from "../../lab/playwright/test"

test.describe("the sidebar and the chat's top bar", () => {
  test.beforeEach(async ({ mount }) => {
    await mount("app-openrho-frame--sidebar-and-top-bar")
  })

  test("the top bar names the open chat; picking another chat in the sidebar opens it", async ({ page }) => {
    const top = page.locator('[data-component="openrho-chat-top"]')
    await expect(top).toContainText("Fix the login page")
    // Where it works stands before who answers, each its own word now.
    await expect(top).toContainText("openrho")
    await expect(top).toContainText("Rho")
    await expect(page.getByRole("button", { name: /^Fix the login page/ })).toContainText("Working")
    const email = page.getByRole("button", { name: /^Draft the launch email/ })
    await expect(email).toContainText("Needs you")
    await expect(email).not.toHaveAttribute("aria-current")
    await email.click()
    await expect(email).toHaveAttribute("aria-current", "true")
    await expect(top).toContainText("Draft the launch email")
  })

  test("beside Windows' title buttons in a small window the title keeps its words and nothing goes under them", async ({
    page,
  }) => {
    const top = page.locator('[data-component="openrho-chat-top"]')
    await page.setViewportSize({ width: 784, height: 640 })
    await top.evaluate((header) => {
      header.style.setProperty("--openrho-window-controls", "138px")
      // The app's own column gives way to the window; the lab's is a bare one.
      header.parentElement!.style.minWidth = "0"
    })
    const last = await top.getByRole("button", { name: "More" }).boundingBox()
    expect(last!.x + last!.width).toBeLessThanOrEqual(784 - 138)
    const cut = await top.getByRole("heading").evaluate((title) => title.scrollWidth - title.clientWidth)
    expect(cut).toBe(0)
  })

  test("the open chat's title is the page's heading, so assistive tech can find it", async ({ page }) => {
    const top = page.locator('[data-component="openrho-chat-top"]')
    await expect(top.getByRole("heading", { level: 1, name: "Fix the login page", exact: true })).toBeVisible()
  })

  test("the sidebar shows the account's credit, and its buttons ask for their commands", async ({ page }) => {
    const side = page.locator('[data-component="openrho-sidebar"]')
    await expect(side.getByText("$12.50")).toBeVisible()
    await side.getByRole("button", { name: "Marketplace" }).click()
    await expect(page.getByTestId("ran")).toHaveText("panel front")
    await expect(side.getByRole("button", { name: "Add credit" })).toBeVisible()
    await side.getByRole("button", { name: /^Signed in as alex@example.test/ }).click()
    await expect(page.getByTestId("ran")).toHaveText("panel credit")
    await side.getByRole("button", { name: "New chat" }).click()
    await expect(page.getByTestId("ran")).toHaveText("tab.new")
  })

  test("the side bar's foot says who is signed in, with Settings beside it", async ({ page }) => {
    const side = page.locator('[data-component="openrho-sidebar"]')
    await expect(side.getByRole("button", { name: "Signed in as alex@example.test. Open your account" })).toBeVisible()
    await side.getByRole("button", { name: "Settings", exact: true }).click()
    await expect(page.getByTestId("ran")).toHaveText("settings.open")
  })
})

// The updater's button is a titlebar item and the frame hides the titlebar: 2.5.7 had its update ready and said nothing.
test("a downloaded update shows under New chat, and pressing it installs it", async ({ mount, page }) => {
  await mount("app-openrho-frame--update-ready")
  const side = page.locator('[data-component="openrho-sidebar"]')
  await side.getByRole("button", { name: "Update OpenRho Restarts. Your chats stay." }).click()
  await expect(page.locator('[data-component="openrho-updating"]')).toContainText("Updating OpenRho")
  await expect(side.locator(".openrho-update")).toHaveCount(0)
})

test("an update waits for the last chat, can be called off, and then installs by itself", async ({ mount, page }) => {
  await mount("app-openrho-frame--update-busy")
  const update = page.locator('[data-component="openrho-sidebar"] .openrho-update')
  await expect(update).toHaveText("Update when this is done A chat is not finished yet.")
  await update.click()
  await expect(update).toHaveText("It updates after this Tap to cancel.")
  await update.click()
  await expect(update).toHaveText("Update when this is done A chat is not finished yet.")
  await update.click()
  await page.getByRole("button", { name: "All chats done" }).click()
  await expect(page.locator('[data-component="openrho-updating"]')).toContainText("Your chats stay.")
})

test("an update that did not install says so and can be tried again", async ({ mount, page }) => {
  await mount("app-openrho-frame--update-fails")
  const update = page.locator('[data-component="openrho-sidebar"] .openrho-update')
  await update.click()
  await expect(update).toContainText("The update did not work")
  await page.locator(".openrho-update-pill", { hasText: "Try again" }).click()
  await expect(page.locator('[data-component="openrho-updating"]')).toBeVisible()
})

test("one card names the chats that were cut off, opens them, and stays away once closed", async ({ page, mount }) => {
  await mount("app-openrho-frame--cut-off")
  const card = page.locator('[data-component="openrho-cut-off"]')
  await expect(card).toContainText("7 chats were cut off")
  await expect(card).toContainText("and 4 more")
  await expect(page.getByRole("button", { name: /^Old job 7/ })).toContainText("Cut off")
  await card.getByRole("button", { name: "Old job 3" }).click()
  await expect(page.locator('[data-component="openrho-chat-top"]')).toContainText("Old job 3")
  await card.getByRole("button", { name: "Dismiss" }).click()
  await expect(card).toHaveCount(0)
  await mount("app-openrho-frame--cut-off")
  await expect(page.getByRole("button", { name: /^Old job 7/ })).toBeVisible()
  await expect(card).toHaveCount(0)
})

test("a single chat that was cut off says so in its row, without a card", async ({ page, mount }) => {
  await mount("app-openrho-frame--one-cut-off")
  await expect(page.getByRole("button", { name: /^Old job 1/ })).toContainText("Cut off")
  await expect(page.locator('[data-component="openrho-cut-off"]')).toHaveCount(0)
})
