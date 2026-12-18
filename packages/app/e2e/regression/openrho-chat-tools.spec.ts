import { expect, test, type Page } from "@playwright/test"
import { sessionHref } from "../utils/app"
import { mockWorkspace } from "../utils/workspace"

// OpenRho's frame hides OpenCode's session header, whose context usage and Session details controls showed what a
// chat costs and which MCPs it has on. The frame's chat top bar carries both.

const chat = { id: "ses_chat_tools", title: "Draft the launch post" }

test.use({ viewport: { width: 1440, height: 900 } })

async function open(page: Page) {
  await mockWorkspace(page, {
    name: "ChatTools",
    sessions: [chat],
    mcp: () => [{ name: "figma-desktop", status: { status: "connected" } }],
  })
  await page.goto(sessionHref(chat.id))
  await expect(page.getByRole("heading", { level: 1, name: chat.title })).toBeVisible()

  return page.locator('[data-component="openrho-chat-top"]')
}

test("the chat top bar's context button opens the chat's usage and cost", async ({ page }) => {
  const top = await open(page)
  const usage = top.getByRole("button", { name: "Toggle session context", exact: true })
  const context = page.locator("#review-panel").getByRole("tab", { name: "Context", exact: true })

  await usage.click()
  await expect(context).toHaveAttribute("aria-selected", "true")
  await usage.click()
  await expect(context).toHaveCount(0)
})

test("the chat top bar's Session details lists the chat's MCPs with their switches", async ({ page }) => {
  const top = await open(page)

  await top.getByRole("button", { name: "Session details", exact: true }).click()
  await page.getByRole("button", { name: "MCP", exact: true }).click()
  const mcps = page.getByRole("group", { name: "MCP", exact: true })
  await expect(mcps.locator('[data-slot="truncated-text-label"]').filter({ hasText: "figma-desktop" })).toBeVisible()
  await expect(mcps.getByRole("switch")).toBeChecked()
})
