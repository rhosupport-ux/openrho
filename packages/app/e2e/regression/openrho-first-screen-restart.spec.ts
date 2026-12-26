import { expect, test } from "@playwright/test"
import { NO_PROVIDER, draftHref } from "../utils/app"
import { mockWorkspace } from "../utils/workspace"

// On a slow computer the engine can be replaced while the first screen asks it who is there. That question fails, and
// must be asked again, or a newcomer never sees the first questions.
test.use({ serviceWorkers: "block" })

test.slow()

test("the first questions still come when the engine went away while the app asked", async ({ page }) => {
  const directory = "C:/OpenRho/FirstScreen"
  await mockWorkspace(page, {
    name: "FirstScreen",
    directory,
    sessions: [],
    provider: NO_PROVIDER,
    integrations: [],
    seed: { tabs: [{ draft: "draft_first_screen", directory }] },
  })
  // The opening film already played.
  await page.addInitScript(() => localStorage.setItem("openrho:opening", "1"))
  await page.route("**/api/experimental/harness/sessions*", (route) =>
    route.fulfill({ json: { data: { sessions: [], truncated: false } } }),
  )

  let failed = 0
  let back = false
  await page.route(
    (url) => url.pathname === "/api/experimental/rhobear/profile",
    (route) => {
      if (back) return route.fulfill({ json: { account: null, profile: null, device: null } })
      failed++

      return route.abort("connectionrefused")
    },
  )
  await page.goto(draftHref("draft_first_screen"))
  await expect.poll(() => failed, { timeout: 50_000 }).toBeGreaterThan(0)
  await expect(page.getByRole("heading", { name: "Pick a model to start" })).toBeVisible()
  const questions = page.getByRole("heading", { name: "This is OpenRho.", exact: true })
  await expect(questions).toHaveCount(0)
  back = true

  await expect(questions).toBeVisible({ timeout: 15_000 })
})
