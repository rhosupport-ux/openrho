import { expect, test } from "@playwright/test"
import { openPaletteWorkspace, paletteSession, runCommand } from "../utils/command-palette"

// OpenRho's frame replaces OpenCode's session header, but not the commands it carried: a chat is still renamed and
// deleted from the command palette and the composer's slash commands.

// Rename requests for the open chat (`PATCH /api/session/:id`); the mock stores the new title for later reads.
const renames: unknown[] = []

test.beforeEach(async ({ page }) => {
  renames.length = 0
  page.on("request", (request) => {
    const match = new URL(request.url()).pathname.match(/^\/api\/session\/([^/]+)$/)

    if (request.method() === "PATCH" && match?.[1] === paletteSession.id) renames.push(request.postDataJSON())
  })
  await openPaletteWorkspace(page)
  await expect(page.locator('[data-component="openrho-chat-top"]')).toBeVisible()
})

test("the palette's Rename session renames the chat in a dialog", async ({ page }) => {
  await runCommand(page, "Rename session")
  const title = page.getByRole("dialog").getByRole("textbox", { name: "Rename session" })
  await expect(title).toHaveValue(paletteSession.title)
  await title.fill("Renamed in OpenRho")
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click()

  await expect.poll(() => renames).toEqual([{ title: "Renamed in OpenRho" }])
  await expect(page.getByRole("heading", { level: 1, name: "Renamed in OpenRho" })).toBeVisible()
  await expect(page.getByRole("dialog")).toHaveCount(0)
})

test("/rename with a title renames the chat", async ({ page }) => {
  const editor = page.locator('[data-component="composer-editor"]')
  await editor.fill("/rename Named by slash")
  await editor.press("Enter")

  await expect.poll(() => renames).toEqual([{ title: "Named by slash" }])
  await expect(page.getByRole("heading", { level: 1, name: "Named by slash" })).toBeVisible()
})

test("/server opens the catalog from a connected chat", async ({ page }) => {
  const catalog = "https://api.rhobear.ai/v1/servers/catalog"
  await page.route(catalog, (route) =>
    route.fulfill({
      json: { configs: [], live: true, sources: {}, ordering: {} },
      headers: { "access-control-allow-origin": "*" },
    }),
  )

  const editor = page.locator('[data-component="composer-editor"]')
  await editor.fill("/server")
  await editor.press("Enter")
  await expect(page.getByRole("dialog", { name: "Find your server" })).toBeVisible()
})

test("the palette's Delete session asks before deleting the chat", async ({ page }) => {
  await runCommand(page, "Delete session")

  await expect(page.getByRole("dialog").getByText(`Delete session "${paletteSession.title}"?`)).toBeVisible()
})

test("Mod+F finds in the chat, though the frame hides the header that held the find bar", async ({ page }) => {
  await expect(page.locator("[data-timeline-virtual-content]")).toBeAttached()
  await page.keyboard.press("ControlOrMeta+f")
  const find = page.locator('[data-component="timeline-search-bar"] input')
  await expect(find).toBeFocused()
  await find.press("Escape")
  await expect(find).toHaveCount(0)
})
