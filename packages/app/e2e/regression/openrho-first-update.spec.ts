import { expect, test, type Page } from "@playwright/test"
import { provider, sessionHref } from "../utils/app"
import { assistantMessage, setupTimeline, shell, textPart, userMessage, userText } from "../utils/timeline"
import { expectSessionTitle } from "../utils/waits"
import { mockWorkspace, openSession, openSettings } from "../utils/workspace"

// What the walk of 2.6.0 found, each seen in the app itself.

const open = { id: "ses_first_open", title: "The open chat" }

const waiting = { id: "ses_first_waiting", title: "The waiting chat" }

test("a chat whose command went to the background and waits for a yes says Needs you, never Works", async ({
  page,
}) => {
  await mockWorkspace(page, {
    name: "Waits",
    sessions: [open, { ...waiting, state: { name: "works" }, time: { created: 1, updated: 3, busy: 1, idle: 2 } }],
    sessionStatus: { [waiting.id]: { type: "idle" } },
    sessionPermissions: {
      [waiting.id]: [
        { id: "permission-waits", sessionID: waiting.id, action: "shell", resources: ["ls"], metadata: {}, save: [] },
      ],
    },
    seed: { tabs: [open.id] },
  })
  await page.goto(sessionHref(open.id))
  await expectSessionTitle(page, open.title)

  const row = page.getByRole("link", { name: waiting.title }).or(page.getByRole("button", { name: waiting.title }))
  await expect(row.first()).toBeVisible()
  await expect(page.locator('.rb-chat-state[data-state="needs-you"]').first()).toBeVisible()
  await expect(page.locator('.rb-chat-state[data-state="works"]')).toHaveCount(0)
})

test("a chat whose connector asks something says Needs you, and the card names the tool", async ({ page }, info) => {
  const form = {
    id: "frm_cake",
    sessionID: waiting.id,
    title: "cake-box is requesting input for place_order",
    metadata: { kind: "mcp-elicitation", server: "cake-box", asker: "place_order", message: "Before I order the cake" },
    fields: [{ key: "name", type: "string", title: "Name on the cake" }],
  }

  await mockWorkspace(page, {
    name: "Asks",
    sessions: [open, { ...waiting, time: { created: Date.now() - 30_000, updated: Date.now() - 20_000 } }],
    sessionStatus: { [waiting.id]: { type: "running" } },
    forms: [form],
    seed: { tabs: [open.id] },
  })
  await page.goto(sessionHref(waiting.id))
  await expectSessionTitle(page, waiting.title)

  await expect(page.locator('[data-component="session-elicitation-dock"]')).toContainText(
    "Cake box needs your answer for: place order",
  )
  await expect(page.locator('.rb-chat-state[data-state="needs-you"]')).toHaveCount(1)
  await expect(page.locator('.rb-chat-state[data-state="works"]')).toHaveCount(0)
  await page.screenshot({ path: info.outputPath("asks.png") })
})

test("Settings in a window of its own has the words and the page order of Settings in the app", async ({ page }, info) => {
  const read = async () => {
    const settings = page.getByTestId("settings-screen")
    await expect(settings.getByRole("tab").first()).toBeVisible()
    await expect(settings).toContainText("Who you are to OpenRho, and how it works for you")

    return settings.getByRole("tab").allTextContents()
  }

  await mockWorkspace(page, { name: "Settings", sessions: [open], seed: { tabs: [open.id] } })
  await page.goto("/settings")
  await expect(page.locator('[data-component="openrho-shell"]')).toBeVisible()
  const main = await read()
  await page.screenshot({ path: info.outputPath("in-the-app.png") })

  // The name the app gives the window it opens for Settings.
  await page.evaluate(() => (window.name = "openrho-settings"))
  await page.reload()
  await expect(page.locator('[data-slot="settings-window-shell"]')).toBeVisible()
  expect(await read()).toEqual(main)
  await page.screenshot({ path: info.outputPath("own-window.png") })
})

test("a step that was refused says it did not run", async ({ page }) => {
  const turn = assistantMessage([
    shell("call_refused", "error", "The user rejected permission to use this specific tool call.", "rm -rf old"),
    shell("call_ran", "completed", "done", "ls"),
  ])

  const refused = turn.content.find((part) => part.type === "tool" && part.id === "call_refused")

  if (refused?.type !== "tool" || refused.state.status !== "error") throw new Error("the refused step is missing")
  Object.assign(refused.state.error, { type: "permission.rejected" })

  await setupTimeline(page, { viewport: { width: 1440, height: 900 }, messages: [userMessage(), turn] })
  await page.getByRole("button", { name: /^2 steps/ }).click()
  const steps = page.locator('[data-component="openrho-tool"]')
  await expect(steps.first().locator("summary")).toContainText("Did not run rm -rf old")
  await expect(steps.last().locator("summary")).toContainText("Ran ls")
})

test("deleting a secret asks first, and Cancel keeps it", async ({ page }, info) => {
  const { settings } = await openSettings(page, {
    name: "Secrets",
    flags: { env_secrets: true },
    secrets: [{ id: "sec_one", name: "SHOP_TOKEN", scope: "global", timeCreated: 1, timeUpdated: 1 }],
  })

  await settings.getByRole("tab", { name: "Secrets", exact: true }).click()
  const row = settings.getByText("SHOP_TOKEN", { exact: true })
  const ask = page.getByRole("dialog", { name: "Delete SHOP_TOKEN?", exact: true })
  await settings.getByRole("button", { name: "Delete", exact: true }).click()
  await expect(ask.getByRole("button", { name: "Cancel", exact: true })).toBeFocused()
  await page.screenshot({ path: info.outputPath("secret-ask.png") })
  await ask.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(ask).toBeHidden()
  await expect(row).toBeVisible()

  await settings.getByRole("button", { name: "Delete", exact: true }).click()
  await ask.getByRole("button", { name: "Delete the key", exact: true }).click()
  await expect(row).toHaveCount(0)
})

test("Memory and disk has its name on top", async ({ page }, info) => {
  const { settings } = await openSettings(page, { name: "Disk" })
  await page.route("**/api/experimental/memory-disk**", (route) => {
    const path = new URL(route.request().url()).pathname

    if (path.endsWith("/copies")) return route.fulfill({ json: { enabled: false } })

    if (path.endsWith("/place")) return route.fulfill({ json: { id: "chats", bytes: 2e9, unreadable: 0 } })

    if (path.endsWith("/processes")) return route.fulfill({ json: [] })
    const memory = { total: 16e9, free: 8e9 }

    return route.fulfill({
      json: { memory, disk: { total: 500e9, free: 100e9 }, app: 1e9, loaded: [], stale: [], caches: 0 },
    })
  })
  await settings.getByRole("tab", { name: "Memory and disk", exact: true }).click()
  await expect(settings.getByRole("heading", { name: "Memory and disk", exact: true })).toBeInViewport()
  await page.screenshot({ path: info.outputPath("memory-disk.png") })
})

test("a narrow message box shows every pill whole", async ({ page }, info) => {
  await mockWorkspace(page, {
    name: "Narrow",
    sessions: [open],
    provider: () => provider({ id: "alpha", name: "Alpha model", variants: { low: {}, high: {} } }),
  })
  await page.goto(sessionHref(open.id))
  const box = page.locator('[data-component="composer"]')
  const pills = page.locator('[data-slot="composer-controls"]')
  await expect(page.locator('[data-pop="think"]')).toBeVisible()
  // The width the box has beside an open side panel in a window of 1280.
  await box.evaluate((element) => (element.style.width = "400px"))
  await expect(page.locator(".or-pill-level")).toBeHidden()
  await expect(pills).not.toHaveAttribute("data-overflow-end", "true")
  await page.screenshot({ path: info.outputPath("narrow-box.png") })
})

test("with a file and no words the round button sends it, once", async ({ page }) => {
  const sent: unknown[] = []
  await openSession(page, {
    name: "FileAlone",
    sessions: [open],
    onFileWrite: () => undefined,
    onPrompt: (input) => void sent.push(input.body),
  })
  const button = page.locator('[data-action="composer-submit"]')
  await expect(button).toBeDisabled()
  const transfer = await page.evaluateHandle(() => {
    const value = new DataTransfer()
    value.items.add(new File(["a,b"], "data.csv", { type: "text/csv" }))

    return value
  })
  await page.locator('[data-component="composer"]').dispatchEvent("dragover", { dataTransfer: transfer })
  await page.locator('[data-component="session-dropzone"]').dispatchEvent("drop", { dataTransfer: transfer })
  await expect(page.locator('[data-component="composer-attachments"]')).toContainText("data.csv")
  await expect(button).toHaveAttribute("data-does", "send")
  await button.click()
  await expect.poll(() => sent.length).toBe(1)
  expect(JSON.stringify(sent[0]).split("Attached file: ").length - 1).toBe(1)
})

async function openPart(page: Page) {
  const corner = (x: number, y: number, z: number) => `vertex ${x} ${y} ${z}`
  const side = (...corners: string[]) => ["facet normal 0 0 0", "outer loop", ...corners, "endloop", "endfacet"]
  const [a, b, c, d] = [corner(0, 0, 0), corner(20, 0, 0), corner(0, 20, 0), corner(0, 0, 20)]
  const solid = [side(a!, c!, b!), side(a!, b!, d!), side(a!, d!, c!), side(b!, c!, d!)].flat()
  await openSession(page, {
    name: "Solid",
    fileList: () => [],
    fileContent: () => ({ type: "text", content: ["solid corner", ...solid, "endsolid corner"].join("\n") }),
    pageMessages: () => ({
      items: [
        {
          id: "msg_solid",
          type: "assistant",
          agent: "build",
          model: { id: "test", providerID: "opencode" },
          content: [{ type: "text", text: "[The part](corner.stl)" }],
          time: { created: 1, completed: 2 },
        },
      ],
    }),
  })
  await page.getByRole("link", { name: "The part", exact: true }).click()

  return page.locator("#review-panel")
}

test("an STL file opened from a chat is drawn beside it", async ({ page }, info) => {
  const panel = await openPart(page)
  await expect(panel.getByRole("img", { name: "corner.stl", exact: true })).toBeVisible()
  // The size stands in the panel's own bar, which has no room for it at this width.
  await expect(panel.getByText("20 × 20 × 20 mm")).toBeAttached()
  await page.screenshot({ path: info.outputPath("stl.png") })
})

test("a computer that cannot draw 3D says so, and calls no shape a binary file only", async ({ page }) => {
  await page.addInitScript(() => {
    const get = HTMLCanvasElement.prototype.getContext

    // SAFETY: only the kinds of drawing this computer lacks are taken away; every other call goes on as it was.
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      return kind.includes("webgl") ? null : (get as (...all: unknown[]) => unknown).call(this, kind, ...rest)
    } as typeof get
  })
  const panel = await openPart(page)
  await expect(panel.getByText("This is a 3D shape, and this computer cannot draw 3D.")).toBeVisible()
  await expect(panel.getByText(/binary file/i)).toHaveCount(0)
})

test("Graphite can be picked where the colors are", async ({ page }) => {
  const { settings } = await openSettings(page, { name: "Look" })
  await settings.getByRole("tab", { name: "Preferences", exact: true }).click()
  await settings.locator('[data-action="settings-theme"]').click()
  await page.getByRole("option", { name: "Graphite", exact: true }).click()
  await expect(page.locator("html")).toHaveAttribute("data-theme", "graphite")
})

test("Listen stands beside Copy and never over it", async ({ page }) => {
  await setupTimeline(page, {
    viewport: { width: 1280, height: 800 },
    messages: [userMessage(), assistantMessage([textPart("prt_copy", "The words to copy.")])],
  })
  const row = page.locator('[data-slot="text-part-copy-wrapper"]').first()
  const copy = row.getByRole("button", { name: "Copy response" })
  await copy.hover()

  // Only the desktop app reads aloud, so the shut bar is put where it stands there; its sheet is the app's own.
  const margins = await row.evaluate((element) => {
    const bar = () => {
      const made = document.createElement("div")
      made.className = "rb-listen-bar"
      made.dataset.state = "closed"
      made.append(document.createElement("button"))

      return made
    }

    const place = document.createElement("span")
    place.dataset.slot = "text-part-listen"
    place.append(bar())
    element.children[0]!.after(place)
    const alone = document.body.appendChild(bar())

    return [alone, place.firstElementChild!].map((item) => getComputedStyle(item).marginInlineStart)
  })
  expect(margins).toEqual(["-18px", "0px"])

  const [left, right] = await Promise.all([copy.boundingBox(), row.locator(".rb-listen-bar").boundingBox()])
  expect(right!.x).toBeGreaterThanOrEqual(left!.x + left!.width)
})

test("what the person pointed at reads in the sent bubble's own color", async ({ page }) => {
  const asked = userMessage([userText("make this bigger")])

  Object.assign(asked, {
    metadata: {
      displayText: "make this bigger",
      comments: [
        {
          path: "/repo/app.ts",
          comment: "make this bigger",
          selection: { startLine: 2, startChar: 0, endLine: 2, endChar: 0 },
          origin: "review",
        },
      ],
    },
  })
  await setupTimeline(page, {
    viewport: { width: 1280, height: 800 },
    messages: [asked, assistantMessage([textPart("prt_done", "Done.")])],
  })
  const quote = page.locator('[data-slot="user-message-quote"]').first()
  await expect(quote).toBeVisible()
  const colors = await quote.evaluate((element) => [
    getComputedStyle(element).color,
    getComputedStyle(element.closest('[data-slot="user-message-text"]')!).color,
  ])
  expect(colors[0]).toBe(colors[1])
})

test("zoomed in, the side bar still shows five chats and the account", async ({ page }, info) => {
  const chats = Array.from({ length: 9 }, (_, i) => ({ id: `ses_zoom_${i}`, title: `Chat number ${i}` }))

  // What a window of 1280 by 800 leaves after three steps of Ctrl and plus.
  await page.setViewportSize({ width: 853, height: 533 })
  await mockWorkspace(page, { name: "Zoomed", sessions: chats })
  await page.goto(sessionHref(chats[0]!.id))
  await expectSessionTitle(page, chats[0]!.title)
  const side = page.locator('[data-component="openrho-sidebar"]')
  await expect(side).toBeVisible()
  expect((await side.locator(".openrho-chats").boundingBox())!.height).toBeGreaterThan(160)
  await expect(side.getByText("e2e@rhobear.test")).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: info.outputPath("zoomed.png") })
  await side.getByRole("button", { name: "Add credit" }).scrollIntoViewIfNeeded()
  await expect(side.getByRole("button", { name: "Marketplace" })).toBeInViewport({ ratio: 1 })
  await expect(side.getByText("e2e@rhobear.test")).toBeInViewport({ ratio: 1 })
  await page.screenshot({ path: info.outputPath("zoomed-end.png") })
})

test("About leads to the privacy page and the terms", async ({ page }, info) => {
  const { settings } = await openSettings(page, { name: "Legal" })

  await settings.getByRole("tab", { name: "About", exact: true }).click()
  await expect(settings.getByRole("link", { name: "Privacy", exact: true })).toHaveAttribute(
    "href",
    "https://rhobear.ai/privacy",
  )
  await expect(settings.getByRole("link", { name: "Terms", exact: true })).toHaveAttribute(
    "href",
    "https://rhobear.ai/terms",
  )
  await page.screenshot({ path: info.outputPath("about.png") })
})

test("a picked picture wears no ring", async ({ page }, info) => {
  const { settings } = await openSettings(page, { name: "Picked" })

  await settings.getByRole("tab", { name: "Look", exact: true }).click()
  const picked = settings.locator('.or-look-pictures > [aria-checked="true"]')
  await expect(picked).toBeVisible()
  expect(await picked.evaluate((node) => getComputedStyle(node).borderTopColor)).toBe("rgba(0, 0, 0, 0)")
  await settings.locator(".or-look-waves").scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath("picked.png") })
})
