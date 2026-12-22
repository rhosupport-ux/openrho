import { expect, test } from "../../lab/playwright/test"

test.describe("the sidebar and the chat's top bar", () => {
  test.beforeEach(async ({ mount }) => {
    await mount("app-openrho-frame--sidebar-and-top-bar")
  })

  test("the top bar names the open chat; picking another chat in the sidebar opens it", async ({ page }) => {
    const top = page.locator('[data-component="openrho-chat-top"]')
    await expect(top).toContainText("Fix the login page")
    await expect(top).toContainText("Working")
    const email = page.getByRole("button", { name: /Draft the launch email/ })
    await expect(email).toContainText("Needs you")
    await expect(email).not.toHaveAttribute("aria-current")
    await email.click()
    await expect(email).toHaveAttribute("aria-current", "true")
    await expect(top).toContainText("Draft the launch email")
    await expect(top).toContainText("Needs you")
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
    const account = await top.getByRole("button", { name: "Account and settings" }).boundingBox()
    expect(account!.x + account!.width).toBeLessThanOrEqual(784 - 138)
    const cut = await top.getByRole("heading").evaluate((title) => title.scrollWidth - title.clientWidth)
    expect(cut).toBe(0)
  })

  test("the open chat's title is the page's heading, so assistive tech can find it", async ({ page }) => {
    const top = page.locator('[data-component="openrho-chat-top"]')
    await expect(top.getByRole("heading", { level: 1, name: "Fix the login page", exact: true })).toBeVisible()
  })

  test("the sidebar shows the account's credit, and its buttons ask for their commands", async ({ page }) => {
    await expect(page.getByText("$12.50 left")).toBeVisible()
    await expect(page.getByRole("button", { name: /^API keys.*1 provider/ })).toBeVisible()
    await page.getByRole("button", { name: /^API keys/ }).click()
    await expect(page.getByTestId("ran")).toHaveText("panel keys")
    await page.getByRole("button", { name: /^Marketplace.*\$12\.50 credit/ }).click()
    await expect(page.getByTestId("ran")).toHaveText("panel models")
    await page.getByRole("button", { name: "New chat" }).click()
    await expect(page.getByTestId("ran")).toHaveText("tab.new")
    await page.getByRole("button", { name: "Account and settings" }).click()
    await expect(page.getByTestId("ran")).toHaveText("settings.open")
  })

  test("the side bar's foot says who is signed in, with Settings beside it", async ({ page }) => {
    const side = page.locator('[data-component="openrho-sidebar"]')
    await expect(side.getByRole("button", { name: "Signed in as alex@example.test. Open settings" })).toBeVisible()
    await side.getByRole("button", { name: "Settings", exact: true }).click()
    await expect(page.getByTestId("ran")).toHaveText("settings.open")
  })
})

// The updater's button is a titlebar item and the frame hides the titlebar: 2.5.7 had its update ready and said nothing.
test("a downloaded update shows in the side bar, and pressing it installs it", async ({ mount, page }) => {
  await mount("app-openrho-frame--update-ready")
  const side = page.locator('[data-component="openrho-sidebar"]')
  const update = side.getByRole("button", { name: "Update Install and restart" })
  await expect(update).toBeInViewport()
  await update.click()
  await expect(side.getByRole("button", { name: "Update Installing…" })).toBeDisabled()
})

// Outside the frame the steps are OpenCode's own renderers, which need the session's providers; toolView's
// "opencode" branch is in model.test.ts and the card hook in card-override.test.ts.
test.describe("steps in the frame", () => {
  test("in the frame each step is a card that opens on what came back", async ({ mount, page }) => {
    await mount("app-openrho-steps--in-the-frame")
    const cards = page.locator('[data-component="openrho-tool"]')
    // ls, the failed write and the read.
    await expect(cards).toHaveCount(3)
    await expect(cards.filter({ hasText: "Write file" })).toContainText("Failed")
    // Opened, a card mounts OpenCode's own row for the step; this lab has no tool renderers, so it is the generic row.
    // The whole output and error in a real chat are e2e openrho-step-cards.
    const ls = cards.filter({ hasText: "List the files" })
    await expect(ls).not.toContainText("command=ls")
    await ls.locator("summary").click()
    await expect(ls).toContainText("command=ls")
    await expect(cards.filter({ hasText: "Read file" })).toContainText("app.ts")
    await expect(page.locator('[data-component="openrho-credit"]')).toContainText("You're out of credit.")
  })
})
