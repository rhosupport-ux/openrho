import { expect, test, type Page } from "@playwright/test"
import { project, provider } from "../utils/app"
import { mockMissingLocation } from "../utils/mock-server"
import { openDraft, openSession } from "../utils/workspace"

// "There's no way to tell what folder you're spawning the session in".

test.use({
  serviceWorkers: "block",
  viewport: { width: 1280, height: 900 },
  permissions: ["clipboard-read", "clipboard-write"],
})

const model = provider({ id: "place-model", name: "Place Model" })

const chip = (page: Page) => page.getByRole("button", { name: "Start in", exact: true })

test("a new chat says its folder in the box and its path under the heading, and copies it", async ({ page }) => {
  await openDraft(page, { name: "Downloads", provider: model })

  // It is the first pill of the box.
  await expect(chip(page)).toHaveText("Downloads")
  await expect(page.locator('[data-slot="composer-controls"] .or-pill').first()).toHaveClass(/or-place-chip/)

  const line = page.locator(".or-place-line")
  await expect(line).toHaveText("C:/OpenRho/Downloads")
  await line.click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("C:/OpenRho/Downloads")

  await chip(page).click()
  await expect(page.getByRole("menuitem", { name: /Browse/ })).toBeVisible()
  await expect(page.getByRole("textbox", { name: "Type or paste a path" })).toBeVisible()
})

test("two folders of one name are told apart", async ({ page }) => {
  const shop = "C:/work/shop/site"
  const blog = "C:/work/blog/site"

  await openDraft(page, {
    name: "Twins",
    directory: shop,
    provider: model,
    projects: [
      project({ id: "proj_twins", directory: shop, name: "site" }),
      project({ id: "proj_blog", directory: blog, name: "site" }),
    ],
    project: { name: "site" },
  })

  await expect(chip(page)).toHaveText("shop/site")
})

test("the home folder is called that", async ({ page }) => {
  await openDraft(page, { name: "Ann", directory: "C:/Users/ann", home: "C:/Users/ann", provider: model })

  await expect(chip(page)).toHaveText("Your home folder")
  await expect(page.locator(".or-place-line")).toHaveText("C:/Users/ann")
})

test("a path of 180 letters is cut in the middle and whole on hover", async ({ page }) => {
  const directory = `C:/Users/ann/${"a-rather-long-folder/".repeat(8)}site`
  expect(directory.length).toBeGreaterThan(180)

  await openDraft(page, { name: "Long", directory, provider: model })

  const line = page.locator(".or-place-line")
  await expect(line).toContainText("…")
  await expect(line).toContainText("a-rather-long-folder/site")
  await expect(line).toHaveAttribute("title", directory)
  await expect(chip(page)).toHaveText("site")
})

test("a folder that is gone says so", async ({ page }) => {
  await openDraft(page, {
    name: "Gone",
    provider: model,
    beforeOpen: async () => void (await mockMissingLocation(page, "C:/OpenRho/Gone")),
  })

  await expect(page.locator(".or-place-line")).toHaveText("This folder is gone. Pick another.")
})

test("a running chat names its folder in the top line, with the path one press away", async ({ page }) => {
  await openSession(page, { name: "Running", provider: model })

  const head = page.locator('[data-component="openrho-chat-place"]')
  await expect(head).toHaveText("Running")
  await head.click()
  await expect(page.locator(".or-place-path")).toHaveText("C:/OpenRho/Running")
  await page.getByRole("menuitem", { name: "Copy path" }).click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("C:/OpenRho/Running")
})

test("a typed path is taken only when a folder is there", async ({ page }) => {
  await openDraft(page, {
    name: "Typed",
    provider: model,
    beforeOpen: async () => void (await mockMissingLocation(page, "C:/OpenRho/Nowhere")),
  })

  await chip(page).click()
  const path = page.getByRole("textbox", { name: "Type or paste a path" })
  await path.fill("C:/OpenRho/Nowhere")
  await path.press("Enter")
  await expect(page.getByRole("alert")).toHaveText("There is no folder there.")
  await expect(chip(page)).toHaveText("Typed")

  // As "Copy as path" on Windows pastes it.
  await path.fill('"C:/OpenRho/Elsewhere"')
  await path.press("Enter")
  await expect(chip(page)).toHaveText("Elsewhere")
  await expect(page.locator(".or-place-line")).toHaveText("C:/OpenRho/Elsewhere")
})

test("a typed folder inside a project is where the chat starts, not the project's own", async ({ page }) => {
  const inside = "C:/OpenRho/Whole/packages/site"
  const created: object[] = []
  await openDraft(page, {
    name: "Whole",
    provider: model,
    onSessionCreate: (body) => void created.push(body),
  })

  await chip(page).click()
  const path = page.getByRole("textbox", { name: "Type or paste a path" })
  await path.fill(inside)
  const told = page.waitForResponse((response) => {
    const url = new URL(response.url())
    return url.pathname === "/api/location" && url.searchParams.get("location[directory]") === inside
  })
  await path.press("Enter")
  // The engine has said which project the folder belongs to: the folder stays all the same.
  await told
  await expect(page.locator(".or-place-line")).toHaveText(inside)

  await page.locator('[data-component="composer-editor"]').fill("What is here?")
  await page.keyboard.press("Enter")
  await expect.poll(() => created.length).toBe(1)
  expect(created[0]).toMatchObject({ location: { directory: inside } })
  // The next new chat of the project follows the last one, and nobody asked for a copy here.
  const last = () =>
    page.evaluate(
      () =>
        Object.values(localStorage)
          .join()
          .match(/"lastUsed":\{[^{}]*\}/)?.[0],
    )
  await expect.poll(last).toContain(':"local"')
})

test("on a screen 320 wide the path stands under the box, with its last folder, and nothing runs off", async ({
  page,
}) => {
  const directory = "C:/Users/ann/a-folder-with-quite-a-long-name-for-a-phone/site"
  await page.setViewportSize({ width: 320, height: 700 })
  await openDraft(page, { name: "Narrow", directory, provider: model })

  const line = page.locator(".or-place-line")
  await expect(line).toBeInViewport({ ratio: 1 })
  await expect(line).toHaveAttribute("title", directory)
  await expect(line).toContainText("site")
  await expect.poll(() => line.locator("bdi").evaluate((node) => node.scrollWidth <= node.clientWidth)).toBe(true)

  await line.click()
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(directory)
})
