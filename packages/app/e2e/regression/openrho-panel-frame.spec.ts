import { expect, test } from "@playwright/test"
import { assistantMessage, setupTimeline, textPart, userMessage } from "../utils/timeline"
import { openPlace } from "../utils/openrho-frame"

// The panels (API keys, Marketplace and the rest) lie over whatever the window shows, which stays laid out beneath.

const open = async (page: Parameters<typeof setupTimeline>[0]) => {
  await setupTimeline(page, {
    viewport: { width: 1280, height: 752 },
    messages: [
      userMessage(),
      assistantMessage([
        textPart("prt_long", Array.from({ length: 120 }, (_, index) => `Paragraph ${index}.`).join("\n\n")),
      ]),
    ],
  })
}

const gear = (page: Parameters<typeof setupTimeline>[0]) =>
  page.locator('[data-component="openrho-sidebar"]').getByRole("button", { name: "Settings", exact: true })

const wheel = async (page: Parameters<typeof setupTimeline>[0]) => {
  await page.mouse.move(800, 400)

  for (let i = 0; i < 20; i++) await page.mouse.wheel(0, 600)
  await page.waitForTimeout(500)
}

test("the Settings gear opens Settings from a panel, also when Settings already lies under it", async ({ page }) => {
  // The first Settings loads its code, which takes a busy machine longer than the usual wait.
  test.slow()
  await open(page)
  const panel = page.locator('[data-component="openrho-panel"]')

  // Twice: the first Settings opens over the chat, the second is asked for with Settings under the panel.
  for (const _ of [1, 2, 3]) {
    await openPlace(page, "API keys")
    await expect(panel).toBeVisible()
    await gear(page).click()
    await expect(panel).toHaveCount(0, { timeout: 45_000 })
    // At once: when the panel leaves, Settings is there, never the chat in between.
    await expect(page.getByRole("heading", { name: "Preferences" })).toBeVisible({ timeout: 2_000 })
  }
})

for (const under of ["a long chat", "Settings"]) {
  test(`a panel over ${under} cannot be scrolled away into empty space`, async ({ page }) => {
    await open(page)

    if (under === "Settings") {
      await gear(page).click()
      await expect(page.getByRole("heading", { name: "Preferences" })).toBeVisible()
    }

    // On Windows the page under a panel was seen growing taller than the window, which made the frame itself scroll.
    await page
      .locator("main")
      .first()
      .evaluate((main) => {
        const tall = document.createElement("div")
        tall.style.cssText = "height: 3000px; flex: none"
        main.append(tall)
      })
    await openPlace(page, "API keys")
    const panel = page.locator('[data-component="openrho-panel"]')
    await expect(panel).toBeVisible()

    const before = await panel.boundingBox()
    await wheel(page)
    expect(await panel.boundingBox()).toEqual(before)
  })
}

// Reading an answer that never came threw, and the whole window turned into "Something went wrong" (2.6.0).
for (const [what, answer, says] of [
  [
    "does not answer",
    // SAFETY: the server's wire body for a service that cannot answer, which the client decodes into its own error.
    // oxlint-disable-next-line anti-slop-effect/no-manual-tagged-construction -- see SAFETY above
    { status: 503, json: { _tag: "ServiceUnavailableError", message: "Local memory is unavailable." } },
    "Memory did not answer.",
  ],
  ["answers nonsense", { status: 200, json: { data: 5 } }, "This page could not open. Everything else still works."],
] as const) {
  test(`a page whose service ${what} says so in its place, and the window stays`, async ({ page }) => {
    await open(page)
    const headers = { "access-control-allow-origin": "*" }
    await page.route(/\/api\/experimental\/memory(\?|$)/, (route) =>
      route.fulfill({ headers, json: { data: { enabled: true } } }),
    )
    await page.route(/\/api\/experimental\/memory\/(search|folder)/, (route) => route.fulfill({ headers, ...answer }))
    const panel = page.locator('[data-component="openrho-panel"]')

    await openPlace(page, "Memory")
    await expect(panel.getByText(says).first()).toBeVisible()
    await expect(page.getByText("Something went wrong")).toHaveCount(0)
    // The next page opens as ever.
    await openPlace(page, "API keys")
    await expect(panel.getByRole("heading", { level: 1, name: "API keys" })).toBeVisible()
  })
}
