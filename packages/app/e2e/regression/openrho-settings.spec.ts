import { expect, test } from "@playwright/test"
import { holdRoute, sessionHref } from "../utils/app"
import { mockWorkspace } from "../utils/workspace"

// OpenRho's frame shows its settings entries (the chat's account button, the sidebar's links) before a chat's
// messages load, and without OpenCode's titlebar, whose settings button registered the command they run.

test("the account button opens settings while the chat itself is still loading", async ({ page }) => {
  const workspace = await mockWorkspace(page, { name: "Held chat" })
  const id = workspace.sessions[0]!.id
  const chat = await holdRoute(page, (url) => url.pathname === `/api/session/${id}`, { method: "GET" })

  await page.goto(sessionHref(id))
  await chat.arrived
  await expect(page.getByRole("heading", { name: "Held chat" })).toBeVisible()
  await page.getByRole("button", { name: "Account and settings", exact: true }).click()
  await expect(page.getByTestId("settings-screen")).toBeVisible()
  chat.release()
})
