import { expect, test, type Locator, type Page } from "@playwright/test"
import { sessionHref } from "../utils/app"
import { openPaletteWorkspace, paletteSession } from "../utils/command-palette"
import { setupTimeline } from "../utils/timeline"
import { expectSessionTitle } from "../utils/waits"
import { mockWorkspace, openSettings } from "../utils/workspace"
import { skipWhatTheFrameReplaces } from "../utils/openrho-frame"

skipWhatTheFrameReplaces()

// Headless Chromium hides scrollbars by default, so a native scrollbar would take no width and the contract below
// could not fail.
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } })

async function geometry(viewport: Locator, row: Locator) {
  return viewport.evaluate(
    (element: HTMLElement, item) => {
      const box = element.getBoundingClientRect()
      const rect = item!.getBoundingClientRect()

      return {
        overflow: element.scrollHeight > element.clientHeight,
        scrollbar: element.offsetWidth - element.clientWidth,
        start: Math.round(rect.left - box.left),
        end: Math.round(box.right - rect.right),
      }
    },
    await row.elementHandle(),
  )
}

const surfaces = [
  {
    name: "a search list",
    async open(page: Page) {
      await openPaletteWorkspace(page, true, [
        { ...paletteSession, time: { ...paletteSession.time } },
        ...Array.from({ length: 23 }, (_, index) => ({
          ...paletteSession,
          id: `ses_menu_scrollbar_${index}`,
          title: `Overflowing result ${index}`,
          time: { created: 1700000000000 - index - 1, updated: 1700000000000 - index - 1 },
        })),
      ])
      await page.getByRole("banner").getByRole("button", { name: "Search chats", exact: true }).click()
      const dialog = page.getByRole("dialog")
      await dialog.getByRole("combobox").fill("Overflowing")
      await expect(dialog.getByRole("option")).toHaveCount(23)

      return {
        viewport: dialog.locator('[data-slot="search-list-scroll"]'),
        row: dialog.getByRole("option", { name: /Overflowing result 0/ }),
      }
    },
  },
  {
    name: "a select",
    async open(page: Page) {
      const view = await openSettings(page, { name: "Menu scrollbars" })
      await view.settings.getByRole("tab", { name: "Notifications", exact: true }).click()
      await view.settings.locator('[data-action="settings-sounds-questions"]').click()
      const listbox = page.getByRole("listbox")
      await expect(listbox.getByRole("option", { name: "Alert 02", exact: true })).toBeVisible()

      return {
        viewport: page.locator('[data-slot="select-v2-content"] [data-component="menu-scroll"] > [data-scrollable]'),
        row: listbox.getByRole("option", { name: "Alert 02", exact: true }),
      }
    },
  },
]

for (const surface of surfaces) {
  test(`${surface.name} overlays its scrollbar so rows keep equal insets while it overflows`, async ({ page }) => {
    const list = await surface.open(page)

    const overlaid = await geometry(list.viewport, list.row)
    expect(overlaid.overflow).toBe(true)
    expect(overlaid.scrollbar).toBe(0)
    expect(overlaid.end).toBe(overlaid.start)

    await page.emulateMedia({ forcedColors: "active" })
    await expect.poll(async () => (await geometry(list.viewport, list.row)).scrollbar).toBeGreaterThan(0)
  })
}

// The user approves every command in this list, so unlike menus it shows a scrollbar when more are below.
test("the permission card shows a scrollbar while its command list overflows", async ({ page }) => {
  const workspace = await mockWorkspace(page, {
    name: "Permission scrollbar",
    sessionPermissions: {
      ses_permission_scrollbar: [
        {
          id: "permission-long",
          sessionID: "ses_permission_scrollbar",
          permission: "shell",
          patterns: Array.from({ length: 40 }, (_, index) => `echo step-${index + 1}`),
          metadata: {},
          always: [],
        },
      ],
    },
  })

  await page.goto(sessionHref(workspace.sessions[0]!.id))
  await expectSessionTitle(page, "Permission scrollbar")

  const list = page.locator('[data-component="openrho-guard"] .or-guard-code')
  await expect(list).toContainText("echo step-40")

  const size = await list.evaluate((element: HTMLElement) => ({
    overflow: element.scrollHeight > element.clientHeight,
    scrollbar: element.offsetWidth - element.clientWidth,
  }))

  expect(size.overflow).toBe(true)
  expect(size.scrollbar).toBeGreaterThan(0)
})

// No grey bars beside the pages (the Marketplace, an agent's page, Automations); scrolling itself stays.
test("a page's own scroll container takes no scroll bar and still scrolls", async ({ page }) => {
  const workspace = await mockWorkspace(page, { name: "No scroll bars" })

  await page.goto(sessionHref(workspace.sessions[0]!.id))
  await expectSessionTitle(page, "No scroll bars")

  const size = await page.evaluate(() => {
    const box = document.body.appendChild(document.createElement("div"))
    box.style.cssText = "height:100px;width:200px;overflow:auto"
    box.appendChild(document.createElement("div")).style.height = "400px"
    box.scrollTop = 50
    const page = { scrollbar: box.offsetWidth - box.clientWidth, top: box.scrollTop }
    // The list of commands the person is asked to approve keeps its bar.
    box.className = "or-guard-code"
    const approval = box.offsetWidth - box.clientWidth
    // So does the card itself, whose answers sit at its end, and each reason in it that is cut at a height.
    box.className = "or-guard"
    box.style.border = "0"
    const card = box.offsetWidth - box.clientWidth
    const rows = document.body.appendChild(document.createElement("dl"))
    rows.className = "or-guard-rows"
    const reason = rows.appendChild(document.createElement("dd"))
    reason.style.cssText = "height:100px;width:200px;overflow:auto;margin:0"
    reason.appendChild(document.createElement("div")).style.height = "400px"

    return { ...page, approval, card, reason: reason.offsetWidth - reason.clientWidth }
  })

  expect(size).toEqual({ scrollbar: 0, top: 50, approval: 8, card: 8, reason: 8 })
})

// The Marketplace is a page like any other: its own scroll container is what scrolls. It asks which of our own parts
// this build has, and a test has none.
async function openMarketplace(page: Page) {
  await page.route("**/api/experimental/addon", (route) => route.fulfill({ json: { items: [] } }))
  await page
    .locator('[data-component="openrho-sidebar"]')
    .getByRole("button", { name: "Marketplace", exact: true })
    .click()
  await expect(page.getByRole("heading", { name: "Everything we make, and all it works with" })).toBeVisible()

  return page.locator('[data-component="openrho-panel"] > .or-body')
}

test("the Marketplace page's scroll container takes no scroll bar and still scrolls", async ({ page }) => {
  await setupTimeline(page, { viewport: { width: 900, height: 500 } })
  const body = await openMarketplace(page)

  const size = await body.evaluate((element: HTMLElement) => {
    element.scrollTop = 80

    return {
      overflow: element.scrollHeight > element.clientHeight,
      scrollbar: element.offsetWidth - element.clientWidth,
      top: element.scrollTop,
    }
  })

  expect(size.overflow).toBe(true)
  expect(size.scrollbar).toBe(0)
  expect(size.top).toBe(80)
})

// A person who asked the system for more contrast keeps the page bars the change leaves to high-contrast modes.
test("a page keeps its scroll bar when the system asks for more contrast", async ({ page }) => {
  await page.emulateMedia({ contrast: "more" })
  await setupTimeline(page, { viewport: { width: 900, height: 500 } })
  const body = await openMarketplace(page)

  const size = await body.evaluate((element: HTMLElement) => ({
    overflow: element.scrollHeight > element.clientHeight,
    scrollbar: element.offsetWidth - element.clientWidth,
  }))

  expect(size.overflow).toBe(true)
  expect(size.scrollbar).toBeGreaterThan(0)
})

// The guard's sheets are where a person says what a folder may start and how freely an agent works: the bar shows
// what lies above the fold before they answer.
test("the folder guard sheet shows a scrollbar while its list overflows", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 })
  const workspace = await mockWorkspace(page, { name: "Folder guard sheet" })
  await page.route("**/api/guard/folder", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            folder: workspace.directory,
            mark: "m1",
            state: "waits",
            items: Array.from({ length: 20 }, (_, index) => ({
              kind: "command",
              name: `command-${index}`,
              text: `run the command number ${index}`,
              file: ".openrho/config.json",
            })),
          },
        ],
      },
    }),
  )
  await page.goto(sessionHref(workspace.sessions[0]!.id))
  await expectSessionTitle(page, "Folder guard sheet")

  const dialog = page.getByRole("dialog")
  await expect(dialog).toContainText("command-19: run the command number 19")
  await expect(dialog.getByRole("button", { name: "Yes, for this folder", exact: true })).toBeVisible()

  const size = await dialog.evaluate((element: HTMLElement) => ({
    overflow: element.scrollHeight > element.clientHeight,
    scrollbar: element.offsetWidth - element.clientWidth,
  }))

  expect(size.overflow).toBe(true)
  expect(size.scrollbar).toBeGreaterThan(0)
})

test("the guard choice sheet shows a scrollbar while its choices overflow", async ({ page }) => {
  await setupTimeline(page, { viewport: { width: 1280, height: 400 } })
  await page.locator('[data-component="openrho-guard-sign"]').click()

  const dialog = page.getByRole("dialog")
  await expect(dialog.getByRole("radio", { name: /Full access/ })).toBeVisible()

  const size = await dialog.evaluate((element: HTMLElement) => ({
    overflow: element.scrollHeight > element.clientHeight,
    scrollbar: element.offsetWidth - element.clientWidth,
  }))

  expect(size.overflow).toBe(true)
  expect(size.scrollbar).toBeGreaterThan(0)
})
