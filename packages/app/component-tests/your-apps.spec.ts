import { expect, test } from "../../lab/playwright/test"

test("the first app says the connector's page opens once; the next one does not", async ({ mount, page }) => {
  await mount("app-your-apps--first")
  await page.getByRole("button", { name: "Connect Gmail" }).click()
  const sheet = page.getByRole("dialog", { name: "Connect Gmail" })
  await expect(sheet).toContainText("A page from Composio opens in your browser")
  await expect(sheet).toContainText("once, not for each app")
  await sheet.getByRole("button", { name: "Open my browser" }).click()
  const gmail = page.locator(".or-con", { hasText: "Gmail" })
  await expect(gmail).toContainText("Waiting for your yes on Google’s page")

  await mount("app-your-apps--every-state")
  await page.getByRole("button", { name: "Connect GitHub" }).click()
  await expect(page.getByRole("dialog")).not.toContainText("Composio")
})

test("every state says what is true and offers the way on", async ({ mount, page }) => {
  await mount("app-your-apps--every-state")
  const card = (app: string) => page.locator(".or-con", { hasText: app })
  await expect(card("Gmail")).toContainText("Connected")
  await expect(card("Google Drive")).toContainText("Google didn’t allow it. Nothing was connected.")
  await expect(card("Google Drive").getByRole("button", { name: "Try again" })).toBeVisible()
  await expect(card("Slack")).toContainText("Nothing is connected yet")
  await expect(card("Notion")).toContainText("Waiting for your sign-in at Composio")
  await card("Google Calendar").getByRole("button", { name: "Cancel" }).click()
  await expect(card("Google Calendar").getByRole("button", { name: "Connect Google Calendar" })).toBeVisible()
})

test("in the chat the job goes on by itself once the app is connected", async ({ mount, page }) => {
  await mount("app-your-apps--in-the-chat")
  const card = page.getByRole("region", { name: "Connect Gmail" })
  await expect(card).toContainText("This needs your Gmail. I will send the summary to your sister.")
  await card.getByRole("button", { name: "Connect Gmail" }).click()
  await page.getByRole("dialog").getByRole("button", { name: "Open my browser" }).click()
  await expect(card).toContainText("Waiting for your yes")
  await card.getByRole("button", { name: "Open the page again" }).click()
  await expect(page.getByText("The agent goes on:")).toContainText("The agent goes on: connected")
})

test("in the chat a person can go on without the app", async ({ mount, page }) => {
  await mount("app-your-apps--in-the-chat")
  await page.getByRole("button", { name: "Go on without Gmail" }).click()
  await expect(page.getByText("The agent goes on:")).toContainText("The agent goes on: skipped")
})

test("stopping a sign-in in the chat gives the choice back, and the way on is there all along", async ({
  mount,
  page,
}) => {
  await mount("app-your-apps--in-the-chat")
  const card = page.getByRole("region", { name: "Connect Gmail" })
  await card.getByRole("button", { name: "Connect Gmail" }).click()
  await page.getByRole("dialog").getByRole("button", { name: "Open my browser" }).click()
  await expect(card).toContainText("Waiting for your yes")
  await expect(card.getByRole("button", { name: "Go on without Gmail" })).toBeEnabled()
  await card.getByRole("button", { name: "Cancel" }).click()
  // Only the sign-in stopped. Whether the job goes on without the app stays theirs to say.
  await expect(card.getByRole("button", { name: "Connect Gmail" })).toBeEnabled()
  await card.getByRole("button", { name: "Go on without Gmail" }).click()
  await expect(page.getByText("The agent goes on:")).toContainText("The agent goes on: skipped")
})

test("an app's own page says Connected only when the app is", async ({ mount, page }) => {
  await mount("app-your-apps--page-not-connected")
  await expect(page.getByRole("heading", { name: "Gmail" })).toBeVisible()
  await expect(page.getByText("Connected", { exact: true })).toHaveCount(0)
  await page.getByRole("button", { name: "Connect Gmail" }).click()
  await page.getByRole("dialog", { name: "Connect Gmail" }).getByRole("button", { name: "Open my browser" }).click()
  await expect(page.getByText("Waiting for your yes on Google’s page")).toBeVisible()

  await mount("app-your-apps--page-connected")
  await expect(page.getByText("Connected", { exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "Use" })).toBeVisible()
})
