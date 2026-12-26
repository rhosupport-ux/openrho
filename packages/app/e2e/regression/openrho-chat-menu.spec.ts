import { expect, test, type Page } from "@playwright/test"
import { sessionHref } from "../utils/app"
import { chatRow } from "../utils/openrho-frame"
import { mockWorkspace } from "../utils/workspace"

// A chat in OpenRho's sidebar takes a right-click, as it did in the original's side list.

const open = { id: "ses_menu_open", title: "Draft the launch post" }

// A whole id, as the engine makes them: only such a one is a mention.
const other = { id: "ses_0menuOther0000000000000000", title: "Fix the invoice total" }

test.use({ viewport: { width: 1440, height: 900 } })

async function menuOf(page: Page, sessionID: string) {
  await chatRow(page, sessionID).click({ button: "right" })
  const menu = page.getByRole("menu")
  await expect(menu).toBeVisible()

  return menu
}

const patched = (page: Page, sessionID: string) =>
  page
    .waitForRequest((r) => r.method() === "PATCH" && new URL(r.url()).pathname === `/api/session/${sessionID}`)
    .then((r) => r.postDataJSON() as Record<string, unknown>)

test.beforeEach(async ({ page }) => {
  await mockWorkspace(page, {
    name: "ChatMenu",
    sessions: [open, other],
    jobs: [
      {
        kind: "subagent",
        id: "job_help",
        sessionID: other.id,
        childSessionID: "ses_menu_helper",
        agent: "general",
        description: "Look",
        status: "running",
        time: { started: 1 },
      },
    ],
    automations: [
      {
        id: "aut_menu",
        name: "Morning check",
        projectID: "global",
        directory: "/repo",
        trigger: { type: "cron", cron: "0 9 * * *" },
        tz: "America/Phoenix",
        action: { type: "prompt", prompt: "Look at the build", to: { session: other.id } },
        status: "active",
        runCount: 0,
        time: { created: 1, updated: 1 },
      },
      {
        id: "aut_event",
        name: "Build watch",
        projectID: "global",
        sessionID: open.id,
        directory: "/repo",
        trigger: { type: "event", server: "ci", event: "build.changed" },
        tz: "America/Phoenix",
        action: { type: "prompt", prompt: "Look at the build", to: { session: open.id } },
        status: "active",
        runCount: 0,
        time: { created: 1, updated: 1 },
      },
    ],
  })
  await page.goto(sessionHref(open.id))
  await expect(page.getByRole("heading", { level: 1, name: open.title })).toBeVisible()
  // The message box takes the focus as it mounts, which closes a menu opened before then.
  await expect(page.locator('[data-component="composer-editor"]')).toBeFocused()
})

test("a right-click on a chat offers what can be done with it, and renames it", async ({ page }) => {
  const menu = await menuOf(page, other.id)
  await expect(menu.getByRole("menuitem")).toHaveText([
    "Rename",
    "Regenerate title",
    "Copy",
    "Copy chat",
    "Export…",
    "Keep It Running…",
    "Write to Another Chat",
    "No other program found on this computer",
    "Choose Several",
    "Archive",
    "Delete…",
  ])

  await menu.getByRole("menuitem", { name: "Rename", exact: true }).click()
  const saved = patched(page, other.id)
  await page.getByRole("dialog").getByRole("textbox").fill("Invoice total is right")
  await page.keyboard.press("Enter")
  expect(await saved).toMatchObject({ title: "Invoice total is right" })
})

test("a chat is told to write to another one: its menu names the others, and the box waits for the message", async ({
  page,
}, info) => {
  const box = page.locator('[data-component="composer-editor"]')
  await box.pressSequentially("the total is 42")
  await page.getByRole("button", { name: "More", exact: true }).click()
  await page.getByRole("menuitem", { name: "Write to Another Chat" }).click()
  await page.screenshot({ path: info.outputPath("tell-menu.png") })
  await page.getByRole("menuitem", { name: other.title, exact: true }).click()
  await expect(box).toHaveText(/^Write to @Fix the invoice total: the total is 42$/)
  await expect(box).toBeFocused()
  await page.keyboard.type(", not 41")
  await expect(box).toHaveText(/the total is 42, not 41$/)
  await page.screenshot({ path: info.outputPath("tell-box.png") })

  const sent = page.waitForRequest(
    (r) => r.method() === "POST" && new URL(r.url()).pathname === `/api/session/${open.id}/prompt`,
  )
  await page.keyboard.press("Enter")
  expect(JSON.stringify((await sent).postDataJSON())).toContain(other.id)
})

test("a chat that is not open opens to write from there", async ({ page }) => {
  await (await menuOf(page, other.id)).getByRole("menuitem", { name: "Write to Another Chat" }).click()
  await page.getByRole("menuitem", { name: open.title, exact: true }).click()
  await expect(page.getByRole("heading", { level: 1, name: other.title })).toBeVisible()
  await expect(page.locator('[data-component="composer-editor"]')).toHaveText(/^Write to @Draft the launch post:\s*$/)
})

test("an archived chat leaves the list, says where it is, and Undo brings it back", async ({ page }) => {
  const menu = await menuOf(page, other.id)
  const away = patched(page, other.id)
  await menu.getByRole("menuitem", { name: "Archive", exact: true }).click()
  expect(await away).toMatchObject({ archived: true })
  await expect(chatRow(page, other.id)).toHaveCount(0)
  await expect(
    page.getByText("“Fix the invoice total” is under Archived, below your chats.", { exact: true }),
  ).toBeVisible()

  const back = patched(page, other.id)
  await page.getByRole("button", { name: "Undo", exact: true }).click()
  expect(await back).toMatchObject({ archived: false })
  await expect(chatRow(page, other.id)).toBeVisible()
})

test("deleting asks first, and the open chat's page does not stay behind", async ({ page }) => {
  await (await menuOf(page, open.id)).getByRole("menuitem", { name: "Delete…", exact: true }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toContainText(open.title)
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(chatRow(page, open.id)).toBeVisible()

  await (await menuOf(page, open.id)).getByRole("menuitem", { name: "Delete…", exact: true }).click()
  await dialog.getByRole("button", { name: "Delete for Good", exact: true }).click()
  await expect(chatRow(page, open.id)).toHaveCount(0)
  await expect(page).not.toHaveURL(new RegExp(open.id))
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable()
})

test("deleting a chat names the helper that still works for it and the automation that needs it", async ({ page }) => {
  await (await menuOf(page, other.id)).getByRole("menuitem", { name: "Delete…", exact: true }).click()
  await expect(page.getByRole("dialog")).toContainText("“Fix the invoice total” and 1 helper that is still working")
  await expect(page.getByRole("dialog")).toContainText("Also delete the automation that runs there: Morning check")
})

test("an automation goes with its chat only when the person says so", async ({ page }, info) => {
  const kinds: string[] = []

  page.on("request", (request) => {
    if (request.method() === "DELETE") kinds.push(new URL(request.url()).pathname)
  })
  await (await menuOf(page, other.id)).getByRole("menuitem", { name: "Delete…", exact: true }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toContainText("If you keep it, it goes on in a new chat of its own.")
  await page.screenshot({ path: info.outputPath("delete-automation.png") })
  await dialog.getByText("Also delete the automation that runs there").click()
  await dialog.getByRole("button", { name: "Delete for Good", exact: true }).click()
  await expect.poll(() => kinds.length).toBe(2)
  expect(kinds[0]).toBe("/api/experimental/automation/aut_menu")
  expect(kinds[1]).toContain(other.id)
})

test("an automation that waits for an event is not offered to keep", async ({ page }, info) => {
  await (await menuOf(page, open.id)).getByRole("menuitem", { name: "Delete…", exact: true }).click()
  const dialog = page.getByRole("dialog")
  await expect(dialog).toContainText("The automation Build watch waits for an event.")
  await expect(dialog.getByRole("checkbox")).toHaveCount(0)
  await page.screenshot({ path: info.outputPath("delete-event.png") })
})

test("an automation that may not go on by itself keeps its chat, and says why", async ({ page }, info) => {
  const gone: string[] = []

  page.on("request", (request) => {
    if (request.method() === "DELETE") gone.push(new URL(request.url()).pathname)
  })
  await page.route("**/api/experimental/automation**", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({
          status: 403,
          headers: { "access-control-allow-origin": "*" },
          json: { _tag: "ForbiddenError", message: "This needs a person's yes" },
        })
      : route.fallback(),
  )
  await (await menuOf(page, other.id)).getByRole("menuitem", { name: "Delete…", exact: true }).click()
  await page.getByRole("dialog").getByRole("button", { name: "Delete for Good", exact: true }).click()
  await expect(page.getByText("“Morning check” does something that needs your yes in this chat")).toBeVisible()
  await page.screenshot({ path: info.outputPath("delete-refused.png") })
  await expect(chatRow(page, other.id)).toBeVisible()
  expect(gone.filter((path) => path.includes("aut_menu") || path.includes(other.id))).toEqual([])
})
