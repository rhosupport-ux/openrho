import { expect, test } from "@playwright/test"
import { holdRoute, sessionHref } from "../utils/app"
import { mockWorkspace } from "../utils/workspace"

const chat = { id: "ses_new_chat", title: "Plan the release", created: 1700000000000 }

test("New chat pressed before the engine has named its folders opens as soon as it has", async ({ page }) => {
  await mockWorkspace(page, { name: "NewChat", sessions: [chat] })
  const session = await holdRoute(page, (url) => url.pathname === `/api/session/${chat.id}`, { method: "GET" })
  const projects = await holdRoute(page, (url) => url.pathname === "/api/project", { method: "GET" })
  await page.goto(sessionHref(chat.id))
  await projects.arrived
  await page.locator(".openrho-new").click()
  await expect(page.getByRole("heading", { name: "New chat", exact: true })).toHaveCount(0)

  projects.release()
  session.release()
  await expect(page.getByRole("heading", { name: "New chat", exact: true })).toBeVisible()
})

test("a model with a star stands on top the next time the list opens", async ({ page }) => {
  await mockWorkspace(page, { name: "NewChat", sessions: [chat] })
  await page.goto(sessionHref(chat.id))
  const pill = page.locator(".or-pill-model")
  await pill.click()
  const star = page.locator(".or-star").last()
  const name = (await star.getAttribute("aria-label")) ?? ""
  await expect(page.getByText("Favorites", { exact: true })).toHaveCount(0)
  await star.click()
  await expect(star).toHaveAttribute("aria-pressed", "true")
  // The rows stay where they are while the list is open.
  await expect(page.getByText("Favorites", { exact: true })).toHaveCount(0)

  await page.keyboard.press("Escape")
  await pill.click()
  await expect(page.getByText("Favorites", { exact: true })).toBeVisible()
  await expect(page.locator(".or-star").first()).toHaveAttribute("aria-label", name)
})
