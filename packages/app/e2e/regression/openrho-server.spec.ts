import { expect, test, type Page } from "@playwright/test"
import { sessionHref } from "../utils/app"
import { mockWorkspace } from "../utils/workspace"
import { openPlace } from "../utils/openrho-frame"

const GIB = 1024 ** 3

async function computer(page: Page, name: string) {
  const workspace = await mockWorkspace(page, { name })
  await page.route("**/api/info", (route) =>
    route.fulfill({
      json: {
        version: "2.0.0",
        pid: 1,
        urls: [],
        paths: { tmp: "/tmp/openrho" },
        health: {
          cpu: { cores: 8, busy: 0.42 },
          memory: { total: 16 * GIB, free: GIB },
          disk: { total: 512 * GIB, free: 200 * GIB },
        },
      },
    }),
  )
  await page.route("**/api/experimental/machine-memory*", (route) =>
    route.fulfill({ json: { total: 16 * GIB, available: GIB, working: 3, chats: [] } }),
  )
  await page.route("https://api.rhobear.ai/v1/servers/catalog", (route) =>
    route.fulfill({
      json: { configs: [], live: true, sources: {}, ordering: {} },
      headers: { "access-control-allow-origin": "*" },
    }),
  )
  await page.route("**/api/experimental/local-model", (route) =>
    route.fulfill({ json: { memory: 16 * GIB, runners: [], downloads: [] } }),
  )
  await page.route("**/api/experimental/key-door", (route) => route.fulfill({ json: { open: false } }))
  await page.route("**/api/pair", (route) => route.fulfill({ json: { devices: [] } }))
  await page.route("**/api/experimental/addon*", (route) => route.fulfill({ json: { unreachable: false, items: [] } }))
  await page.goto(sessionHref(workspace.sessions[0]!.id))
  await expect(page.getByRole("button", { name: /^Places/ })).toBeVisible({ timeout: 420_000 })
}

test("a computer's page says how it is doing", async ({ page }) => {
  test.setTimeout(540_000)
  await computer(page, "Machine health")
  await openPlace(page, "Machines")
  await page.getByRole("button", { name: /this computer/i }).click()

  await expect(page.getByText("42% busy (cores: 8)")).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText(/1 GB free of 16 GB/)).toBeVisible()
  await expect(page.getByText(/200 GB free of 512 GB/)).toBeVisible()
  await expect(page.getByText("Low", { exact: true })).toHaveCount(1)
  // The page's own picture has arrived before the shot is taken.
  await expect
    .poll(() =>
      page
        .locator("img.rb-ic:near(h2)")
        .first()
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0)
  await page.screenshot({ path: "test-results/computer.png" })

  // An OpenRho there from before health was told says so, and shows no old numbers.
  await page.route("**/api/info", (route) =>
    route.fulfill({ json: { version: "2.0.0", pid: 1, urls: [], paths: { tmp: "/tmp/openrho" } } }),
  )
  await expect(page.getByText("Update OpenRho on this computer to see this")).toBeVisible({ timeout: 60_000 })
  await expect(page.getByText("42% busy (cores: 8)")).toHaveCount(0)
  // The same computer keeps the same size either way.
  await expect(page.getByText("16 GB", { exact: true })).toBeVisible()
  await page.screenshot({ path: "test-results/computer-old.png" })
})

test("memory running low shows a card with a way to another computer", async ({ page }) => {
  test.setTimeout(540_000)
  await computer(page, "Memory low")

  // It takes thirty seconds of low memory before the card stands.
  const card = page.getByRole("button", { name: "Get a server" })
  await expect(card).toBeVisible({ timeout: 240_000 })
  await page.screenshot({ path: "test-results/memory-low.png" })
  await card.click()
  await expect(page.getByText("Find your server")).toBeVisible({ timeout: 60_000 })
  await page.screenshot({ path: "test-results/memory-servers.png" })
})

for (const row of [
  {
    // Every updated computer: nobody wrote down who was paired before, so it cannot say there was none.
    when: "never came in",
    older: {},
    title: "No older phone has come in since the update",
    text: "If you paired one with an earlier version, it still can. Remove, and it cannot.",
  },
  {
    when: "came in",
    older: { used: 1_700_000_000_000 },
    title: "Older phones",
    text: "Paired before OpenRho told them apart, so they go together.",
  },
])
  test(`a phone from before the update that ${row.when} is told as it is`, async ({ page }) => {
    test.setTimeout(540_000)
    await computer(page, `Older phone ${row.when}`)
    await page.route("**/api/pair", (route) => route.fulfill({ json: { devices: [], older: row.older } }))
    await openPlace(page, "Machines")
    await expect(page.getByText(row.title, { exact: true })).toBeVisible({ timeout: 60_000 })
    await expect(page.getByText(row.text, { exact: true })).toBeVisible()
  })
