import { expect, test, type Page } from "@playwright/test"
import { fixture, installStressSessionTabs } from "../utils/session-fixture"
import { sessionHref } from "../utils/app"
import { openWithDirection } from "../utils/direction"
import { mockOpenRhoServer } from "../utils/mock-server"
import { expectAppVisible } from "../utils/waits"

for (const direction of ["ltr", "rtl"] as const) {
  for (const width of [1280, 390]) {
  test(`the model and thinking lists open from the box and from the keyboard at ${width}px in ${direction}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await openPickerSession(page, direction)
    const composer = page.locator('[data-component="composer"]')
    const prompt = composer.getByRole("textbox", { name: "Prompt", exact: true })
    const model = composer.locator('[data-pop="model"]')
    const think = composer.locator('[data-pop="think"]')
    const models = page.getByRole("menu", { name: /^Model: / })
    await expect(think).toHaveText("Balanced")
    await think.click()
    const levels = page.getByRole("menu", { name: /^Thinking: / })
    await expect(levels.getByRole("menuitemradio", { name: "Balanced" })).toBeFocused()
    await levels.getByRole("menuitemradio", { name: /^High/ }).click()
    await expect(levels).toHaveCount(0)
    await expect(think).toHaveText("High")

    await prompt.fill("keep me")
    await prompt.press("ControlOrMeta+Quote")
    const find = models.getByRole("searchbox")
    await expect(find).toBeFocused()
    await expect(models).toBeInViewport({ ratio: 1 })
    await find.fill("mobile-c")
    await expect(models.getByRole("menuitemradio")).toHaveCount(1)
    await find.fill("")
    await expect(models.getByRole("menuitemradio")).toHaveCount(3)
    await expect(models.getByRole("menuitemradio", { name: /Model A/ })).toHaveAttribute("aria-checked", "true")
    await page.keyboard.press("Escape")
    await expect(models).toHaveCount(0)
    await expect(model).toBeFocused()

    await model.click()
    await models.getByRole("menuitemradio", { name: /Model C/ }).click()
    await expect(model).toContainText("Mobile Model C")
    // A model without levels shows no pill for them.
    await expect(think).toHaveCount(0)
    await expect(prompt).toBeFocused()
    await expect(prompt).toHaveText("keep me")
  })
  }
}

test.describe("touch composer pickers", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })

  test("model and thinking open with one tap", async ({ page }) => {
    await openPickerSession(page, "ltr")
    expect(await page.evaluate(() => matchMedia("(hover: none)").matches)).toBe(true)
    const composer = page.locator('[data-component="composer"]')
    const think = composer.locator('[data-pop="think"]')
    const levels = page.getByRole("menu", { name: /^Thinking: / })
    await think.tap()
    await levels.getByRole("menuitemradio", { name: /^High/ }).tap()
    await expect(levels).toHaveCount(0)
    await expect(think).toHaveText("High")
    await think.tap()
    await expect(levels).toBeInViewport({ ratio: 1 })
    await page.touchscreen.tap(5, 300)
    await expect(levels).toHaveCount(0)

    await composer.locator('[data-pop="model"]').tap()
    const models = page.getByRole("menu", { name: /^Model: / })
    await expect(models).toBeInViewport({ ratio: 1 })
    await models.getByRole("menuitemradio", { name: /Model B/ }).tap()
    await expect(models).toHaveCount(0)
    await expect(composer.locator('[data-pop="model"]')).toContainText("Mobile Model B")
  })
})

async function openPickerSession(page: Page, direction: "ltr" | "rtl") {
  await mockOpenRhoServer(page, {
    ...fixture,
    sessions: fixture.sessions.map((session) => ({
      ...session,
      model: { id: "mobile-a", providerID: "opencode", variant: "balanced" },
    })),
    provider: {
      all: [
        {
          id: "opencode",
          name: "OpenRho",
          models: Object.fromEntries(
            ["a", "b", "c"].map((id) => [
              `mobile-${id}`,
              {
                id: `mobile-${id}`,
                name: `Mobile Model ${id.toUpperCase()}`,
                cost: { input: 1, output: 1 },
                limit: { context: id === "c" ? 262_144 : 1_000_000 },
                capabilities: {
                  tools: id !== "c",
                  input: id === "c" ? ["text"] : ["text", "image", "pdf"],
                  output: ["text"],
                },
                variants: id === "c" ? {} : { balanced: {}, high: {}, max: {} },
              },
            ]),
          ),
        },
      ],
      connected: ["opencode"],
      default: { providerID: "opencode", modelID: "mobile-a" },
    },
    pageMessages: () => ({ items: [] }),
  })
  await installStressSessionTabs(page)
  await page.addInitScript((direction) => {
    localStorage.setItem("openrho-color-scheme", direction === "rtl" ? "dark" : "light")
    localStorage.setItem(
      "openrho.global.dat:model",
      JSON.stringify({
        user: ["a", "b", "c"].map((id) => ({ providerID: "opencode", modelID: `mobile-${id}`, visibility: "show" })),
        recent: [],
        variant: {},
      }),
    )
  }, direction)
  await openWithDirection(page, sessionHref(fixture.targetID), direction)
  await expectAppVisible(page.getByRole("textbox", { name: "Prompt", exact: true }))
  await expect(page.getByRole("textbox", { name: "Prompt", exact: true })).toBeEditable()
}
