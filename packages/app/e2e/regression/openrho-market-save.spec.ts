import { expect, test, type Page } from "@playwright/test"
import { mockWorkspace } from "../utils/workspace"

async function openMarketplace(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 })
  const directory = "C:/OpenRho/Atlas"

  await mockWorkspace(page, { name: "Atlas", directory, project: { name: "Atlas" }, sessions: [] })
  // Nothing of ours is published here, so the add-on list is empty.
  await page.route("**/api/experimental/addon*", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: '{"unreachable":false,"items":[]}' }),
  )
  // What the Marketplace page asks its computer for, beyond what the shared mock carries.
  await page.route(/\/api\/experimental\/(machine-memory|chat-connectors|rhobear\/servers\/order)/, (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
  )
  await page.goto("/")
  // The app moves to a new chat by itself once it has read the computer; a click before that is taken back.
  await expect(page.getByRole("heading", { name: "What can I do for you?" })).toBeVisible()
  await page.locator(".openrho-front").getByText("Marketplace", { exact: true }).click()
}

// A change on a thing's page that does not save says so there, in words, and Try again makes the same change.
test("a save that fails is told on the thing's page and Try again runs it again", async ({ page }) => {
  const writes: string[] = []
  let refuse = true

  await openMarketplace(page)
  await page.route("**/api/experimental/config", (route) => {
    const request = route.request()

    if (request.method() !== "PATCH") return route.fallback()
    writes.push(request.postData() ?? "")

    return refuse ? route.fulfill({ status: 500 }) : route.fulfill({ status: 204 })
  })

  await page.locator(".or-tabs").getByText("Voice", { exact: true }).click()
  await page.locator("button.or-ours").first().click()
  await expect(page.getByText("Back to Voice")).toBeVisible()

  await page.getByRole("button", { name: "Add Voice", exact: true }).click()
  const confirm = page.getByRole("button", { name: "Add", exact: true })
  await confirm.last().click()

  const told = page.getByText("That didn’t go through. Try again.")
  await expect(told).toBeVisible()
  expect(writes).toHaveLength(1)
  await page.screenshot({ path: "e2e/test-results/nl-L15-save-failed.png" })

  await page.getByRole("button", { name: "Try again", exact: true }).click()
  await expect.poll(() => writes.length).toBe(2)
  expect(writes[1]).toBe(writes[0])
  await expect(told).toBeVisible()

  refuse = false
  await page.getByRole("button", { name: "Try again", exact: true }).click()
  await expect.poll(() => writes.length).toBe(3)
  await expect(told).toBeHidden()
  await page.screenshot({ path: "e2e/test-results/nl-L15-tried-again.png" })
})

// A connector we carry with us is found by its name, on the front and on the Connectors page.
test("a bundled connector is found by name", async ({ page }) => {
  await openMarketplace(page)

  await page.getByRole("textbox", { name: "Search it all" }).or(page.getByPlaceholder("Search it all")).fill("notion")
  await expect(page.getByText("Notion").first()).toBeVisible()
  await page.screenshot({ path: "e2e/test-results/nl-L15-found-front.png" })
  await page.getByRole("textbox", { name: "Search it all" }).or(page.getByPlaceholder("Search it all")).fill("")

  await page.locator(".or-tabs").getByText("Files", { exact: true }).click()
  await page.getByText("More connectors", { exact: true }).click()
  await page
    .getByRole("textbox", { name: "Search the connectors" })
    .or(page.getByPlaceholder("Search the connectors"))
    .fill("notion")
  await expect(page.getByText("Picked for you")).toBeVisible()
  await expect(page.getByRole("button", { name: "Add Notion?" })).toBeVisible()
  await page.screenshot({ path: "e2e/test-results/nl-L15-found-connectors.png" })
})

// When nothing answers, each list the Marketplace reads from outside says so, offers Try again, and counts nothing:
// "All 0" and "0 of 0" read as if there were nothing to sell.
test("the Marketplace says a list could not be reached", async ({ page }) => {
  await openMarketplace(page)
  await page.route(/^https:\/\/api\.rhobear\.ai\//, (route) => route.abort("internetdisconnected"))

  const told = page.getByRole("alert").filter({ hasText: "We could not reach this list" })

  await page.locator(".or-tabs").getByText("Models", { exact: true }).click()
  await expect(told).toBeVisible()
  await expect(told.getByRole("button", { name: "Try again" })).toBeVisible()
  await expect(page.getByText("All 0")).toHaveCount(0)
  await page.screenshot({ path: "e2e/test-results/offline-models.png" })

  await page.locator(".or-tabs").getByText("Business", { exact: true }).click()
  await page
    .getByRole("button", { name: /^Servers/ })
    .first()
    .click()
  await expect(told).toBeVisible()
  await expect(page.getByText("0 of 0")).toHaveCount(0)
  await page.screenshot({ path: "e2e/test-results/offline-servers.png" })

  await page.locator(".or-tabs").getByText("Files", { exact: true }).click()
  await page.getByText("More connectors", { exact: true }).click()
  await page.getByPlaceholder("Search the connectors").fill("weather")
  await expect(told).toBeVisible()
  await page.screenshot({ path: "e2e/test-results/offline-connectors.png" })
})
