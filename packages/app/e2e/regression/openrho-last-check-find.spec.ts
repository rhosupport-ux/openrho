import { expect, test } from "@playwright/test"
import { browseFiles, openReviewLauncher, toggleReview } from "../utils/side-panel"
import { fileDiff, fileNode, openSession } from "../utils/workspace"

// Checker B of the last check of 2.6.0: "Next match" and "Previous match" (Ctrl+G, Ctrl+Shift+G) did nothing.

test.use({ viewport: { width: 1440, height: 900 } })

test("Ctrl+G and Ctrl+Shift+G step through the matches in a file's find", async ({ page }) => {
  await openSession(page, {
    name: "FindStep",
    fileList: () => [fileNode("C:/OpenRho/FindStep", "run.log")],
    fileContent: () => ({ type: "text", content: "the log\nthe log\nthe log" }),
  })
  await browseFiles(page)
  await page.getByRole("treeitem", { name: "run.log", exact: true }).click()
  const first = page.locator('[data-content] [data-line="1"]')
  await expect(first).toBeVisible({ timeout: 30_000 })
  await first.click()
  await page.keyboard.press("Control+f")
  await page.keyboard.type("the log")
  await expect(page.getByText("1/3", { exact: true })).toBeVisible()

  await page.keyboard.press("Control+g")
  await expect(page.getByText("2/3", { exact: true })).toBeVisible()
  await page.keyboard.press("Control+Shift+G")
  await expect(page.getByText("1/3", { exact: true })).toBeVisible()
})

test("Ctrl+G and Ctrl+Shift+G step through the matches in the chat's find", async ({ page }) => {
  await openSession(page, {
    name: "ChatStep",
    pageMessages: () => ({
      items: [{ id: "msg_1", type: "user", text: "show show show", time: { created: 1 } }],
    }),
  })
  await expect(page.getByText("show show show").first()).toBeVisible()
  await page.keyboard.press("Control+f")
  await page.getByPlaceholder("Find...").fill("show")
  const count = page.locator('[data-slot="timeline-search-count"]')
  await expect(count).toHaveText("1/3")

  await page.keyboard.press("Control+g")
  await expect(count).toHaveText("2/3")
  await page.keyboard.press("Control+Shift+G")
  await expect(count).toHaveText("1/3")
})

// w-finish-6: a file stays mounted behind a closed side panel, and went on taking the keys.
for (const [kind, name, content] of [
  ["a file", "run.log", "the log\nthe log\nthe log"],
  ["a preview", "notes.md", "# Notes\n\nshow show"],
] as const)
  test(`with ${kind} opened and the side panel closed again, Ctrl+F finds in the chat`, async ({ page }) => {
    await openSession(page, {
      name: "HiddenFile",
      fileList: () => [fileNode("C:/OpenRho/HiddenFile", name)],
      fileContent: () => ({ type: "text", content }),
      pageMessages: () => ({
        items: [{ id: "msg_1", type: "user", text: "show show show", time: { created: 1 } }],
      }),
    })
    const message = page.locator("[data-timeline-virtual-content]").getByText("show show show").first()
    await expect(message).toBeVisible()
    await browseFiles(page)
    await page.getByRole("treeitem", { name, exact: true }).click()
    const shown =
      kind === "a file" ? page.locator('[data-content] [data-line="1"]') : page.getByRole("heading", { name: "Notes" })
    await expect(shown).toBeVisible({ timeout: 30_000 })

    await toggleReview(page)
    await expect(shown).toBeHidden()
    await message.click()
    await page.keyboard.press("Control+f")
    const find = page.getByPlaceholder("Find...")
    await expect(find).toBeFocused()
    await page.keyboard.type("show")
    const count = page.locator('[data-slot="timeline-search-count"]')
    await expect(count).toHaveText("1/3")
    await page.keyboard.press("Control+g")
    await expect(count).toHaveText("2/3")
    await page.keyboard.press("Escape")
    await expect(find).toHaveCount(0)

    // Open again, the file has its find back.
    await toggleReview(page)
    await expect(shown).toBeVisible()
    await shown.click()
    await page.keyboard.press("Control+f")
    await expect(page.locator(":focus")).toHaveAttribute("placeholder", /Find/)
    await expect(count).toHaveCount(0)
  })

for (const [kind, name, content] of [
  ["a file", "run.log", "the log\nthe log\nthe log"],
  ["a preview", "notes.md", "# Notes\n\nthe log the log"],
] as const)
  test(`the find bar of ${kind} goes with the side panel, and leaves the keys to the chat`, async ({ page }) => {
    await openSession(page, {
      name: "HiddenBar",
      fileList: () => [fileNode("C:/OpenRho/HiddenBar", name)],
      fileContent: () => ({ type: "text", content }),
      pageMessages: () => ({
        items: [{ id: "msg_1", type: "user", text: "show show show", time: { created: 1 } }],
      }),
    })
    await browseFiles(page)
    await page.getByRole("treeitem", { name, exact: true }).click()
    const shown =
      kind === "a file" ? page.locator('[data-content] [data-line="1"]') : page.getByRole("heading", { name: "Notes" })
    await expect(shown).toBeVisible({ timeout: 30_000 })
    await shown.click()
    await page.keyboard.press("Control+f")
    await page.keyboard.type("the log")
    const bar = page.getByText(/^1\/[23]$/)
    await expect(bar).toBeVisible()

    await toggleReview(page)
    await expect(shown).toBeHidden()
    await expect(bar).toHaveCount(0)
    await page.locator("[data-timeline-virtual-content]").getByText("show show show").first().click()
    await page.keyboard.press("Control+f")
    await expect(page.getByPlaceholder("Find...")).toBeFocused()
    await page.keyboard.type("show")
    await expect(page.locator('[data-slot="timeline-search-count"]')).toHaveText("1/3")
  })

test("behind a closed side panel the arrow keys do not step through the changes", async ({ page }) => {
  await openSession(page, {
    name: "HiddenReview",
    vcsDiff: [fileDiff("alpha.ts"), fileDiff("beta.ts"), fileDiff("gamma.ts")],
    pageMessages: () => ({
      items: [{ id: "msg_1", type: "user", text: "show show show", time: { created: 1 } }],
    }),
  })
  await toggleReview(page)
  await openReviewLauncher(page.getByRole("complementary", { name: "Review and files" }))
  const file = page.locator('[data-slot="session-review-v2-file-name"]')
  await expect(file).toHaveText("alpha.ts", { timeout: 30_000 })

  await toggleReview(page)
  await expect(file).toBeHidden()
  await page.locator("[data-timeline-virtual-content]").getByText("show show show").first().click()
  await page.keyboard.press("ArrowRight")

  await toggleReview(page)
  await expect(file).toHaveText("alpha.ts")
  await page.keyboard.press("ArrowRight")
  await expect(file).toHaveText("beta.ts")
})
