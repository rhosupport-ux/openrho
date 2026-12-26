import { expect, test, type Page } from "@playwright/test"
import { setupTimeline, userMessage } from "../utils/timeline"
import { openPlace } from "../utils/openrho-frame"

const at = Date.UTC(2026, 11, 24, 18, 5)

const open = async (page: Page, width: number) => {
  await setupTimeline(page, {
    viewport: { width, height: 860 },
    messages: [userMessage()],
    memory: [
      {
        note: "openrho:one",
        title: "Order button",
        project: "/work/shop",
        at,
        parts: [
          { role: "user", text: "Put the price on the order button." },
          { role: "assistant", text: "It says $24 now.\nTool: edit" },
        ],
      },
      {
        note: "openrho:two",
        title: "Sunday call",
        project: "/work/home",
        at,
        parts: [{ role: "user", text: "Remind me to call on Sunday." }],
      },
    ],
  })
  await openPlace(page, "Memory")

  return page.locator('[data-component="openrho-panel"]')
}

test("a note opens beside the list, says when it was saved, and is edited and deleted there", async ({ page }) => {
  const panel = await open(page, 1280)
  const row = (name: string) => panel.getByRole("button", { name: new RegExp(name) })
  const words = panel.getByRole("textbox", { name: "Edit" })

  // The newest stands open by itself, with its list still there.
  await expect(panel.getByRole("heading", { name: "Order button" })).toBeVisible()
  await expect(panel.getByText(/^Saved December 24, 2026.*, in shop$/)).toBeVisible()
  await expect(panel.getByText("It says $24 now.", { exact: true })).toBeVisible()
  await expect(row("Order button")).toHaveAttribute("aria-current", "true")

  await panel.getByRole("button", { name: "Edit", exact: true }).click()
  await words.fill("The price is $24, with shipping.")

  // Looking at another note, or searching, keeps the words that were not saved yet.
  await row("Sunday call").click()
  await expect(panel.getByRole("heading", { name: "Sunday call" })).toBeVisible()
  await row("Order button").click()
  await expect(words).toHaveValue("The price is $24, with shipping.")
  await panel.getByRole("button", { name: "Save", exact: true }).click()
  await expect(words).toHaveCount(0)
  await expect(panel.locator(".or-parts").getByText("The price is $24, with shipping.")).toBeVisible()

  // Delete asks first, and no is no.
  const ask = page.getByRole("dialog").filter({ hasText: "Delete this from memory?" })
  await panel.getByRole("button", { name: "Delete", exact: true }).click()
  // The question stands over the whole window, not inside the note's column.
  await expect.poll(async () => (await ask.locator("..").boundingBox())?.width).toBeGreaterThan(900)
  await ask.getByRole("button", { name: "Cancel" }).click()
  await expect(row("Order button")).toBeVisible()
  await panel.getByRole("button", { name: "Delete", exact: true }).click()
  await ask.getByRole("button", { name: "Delete", exact: true }).click()
  await expect(row("Order button")).toHaveCount(0)
  await expect(panel.getByRole("heading", { name: "Sunday call" })).toBeVisible()
})

test("a small window shows the list, then the note, with a way back", async ({ page }) => {
  const panel = await open(page, 860)
  const row = panel.getByRole("button", { name: /Sunday call/ })

  await expect(row).toBeVisible()
  await expect(panel.getByRole("heading", { name: "Order button" })).toBeHidden()
  await row.click()
  await expect(panel.getByRole("heading", { name: "Sunday call" })).toBeVisible()
  await expect(row).toBeHidden()
  await panel.getByRole("button", { name: "Memory", exact: true }).click()
  await expect(row).toBeVisible()
})
