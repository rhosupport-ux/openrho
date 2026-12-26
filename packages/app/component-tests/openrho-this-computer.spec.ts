import path from "node:path"
import { fileURLToPath } from "node:url"
import type { Page } from "@playwright/test"
import { expect, test } from "../../lab/playwright/test"

const here = path.dirname(fileURLToPath(import.meta.url))

const card = '[data-component="openrho-this-computer"]'

// The lab's first page builds a large module graph; on a loaded machine it can take half a minute.
test.describe.configure({ timeout: 240_000 })

const open = async (page: Page, id: string) => {
  await page.goto(`/?id=${id}`)
  await expect(page.locator(card)).toBeVisible({ timeout: 120_000 })
}

test("the card says why and offers RHOBEAR before it is asked", async ({ page }) => {
  await open(page, "app-openrho-this-computer--no")

  await expect(
    page.getByText(
      "This computer is too weak for that: it needs a graphics card with about 24 GB of memory, yours has 8.",
    ),
  ).toBeVisible()
  await expect(page.getByText("Imagen 4 can do it with your own key.")).toBeVisible()
  await expect(page.getByText("RHOBEAR can do it for up to $0.40. You have $12.40 left.")).toBeVisible()
})

test("each button only writes its answer into the chat", async ({ page }) => {
  await open(page, "app-openrho-this-computer--no")

  await page.getByRole("button", { name: "Let RHOBEAR do it" }).click()
  await expect(page.getByTestId("answer")).toHaveText("Let RHOBEAR do it.")
  await expect(page.locator(card).getByRole("button")).toHaveCount(0)
  await expect(page.locator(card).getByText("Let RHOBEAR do it.")).toBeVisible()
})

test("try it here and leave it are answers too", async ({ page }) => {
  await open(page, "app-openrho-this-computer--no")
  await page.getByRole("button", { name: "Try it here anyway" }).click()
  await expect(page.getByTestId("answer")).toHaveText("Try it here anyway.")

  await open(page, "app-openrho-this-computer--no")
  await page.getByRole("button", { name: "Leave it" }).click()
  await expect(page.getByTestId("answer")).toHaveText("Leave it.")
})

test("a tool with no price says so, and no credit offers to add some", async ({ page }) => {
  await open(page, "app-openrho-this-computer--no-price")
  await expect(page.getByText("RHOBEAR can do it. The price is not known. You have $12.40 left.")).toBeVisible()

  await open(page, "app-openrho-this-computer--no-credit")
  await expect(page.getByText("RHOBEAR can do it for up to $0.40. You have no credit left.")).toBeVisible()
  await expect(page.getByRole("button", { name: "Add credit" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Let RHOBEAR do it" })).toHaveCount(0)
})

test("signed out asks for the sign-in; no tool claims nothing", async ({ page }) => {
  await open(page, "app-openrho-this-computer--signed-out")
  await expect(page.getByText("RHOBEAR can do it once you have signed in.")).toBeVisible()
  await expect(page.getByRole("button", { name: /Sign in/ })).toBeVisible()

  await open(page, "app-openrho-this-computer--no-tool")
  await expect(page.getByText(/RHOBEAR/)).toHaveCount(0)
  await expect(page.getByRole("button", { name: "Let RHOBEAR do it" })).toHaveCount(0)
})

test("a tight fit says from what it runs well, and that large models run at RHOBEAR", async ({ page }) => {
  await open(page, "app-openrho-this-computer--tight")
  await expect(
    page.getByText("It may run here, but slowly: it runs well from about 20 GB of memory, yours has 16."),
  ).toBeVisible()
  await expect(page.getByText("RHOBEAR runs large models for you: pick one in the model list.")).toBeVisible()
})

test("the card at 1440 wide, light and night", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })

  for (const [theme, name] of [
    ["light", "light"],
    ["dark", "night"],
  ] as const) {
    await page.goto(`/?id=app-openrho-this-computer--no&globals=theme:${theme}`)
    await expect(page.locator(card)).toBeVisible({ timeout: 120_000 })
    await page.screenshot({ path: path.join(here, "test-results", `this-computer-${name}.png`), fullPage: true })
  }
})
