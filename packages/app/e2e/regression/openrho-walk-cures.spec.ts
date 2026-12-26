import { expect, test, type Page } from "@playwright/test"
import { NO_PROVIDER, draftHref } from "../utils/app"
import { openPlace } from "../utils/openrho-frame"
import { setupTimeline, userMessage } from "../utils/timeline"
import { mockWorkspace } from "../utils/workspace"

// Faults the walk of the practice build found on a Mac with Reduce Motion on, in a 1024x768 window (26 Dec).
test.use({ serviceWorkers: "block", viewport: { width: 1024, height: 744 }, contextOptions: { reducedMotion: "reduce" } })

test.slow()

test("a Marketplace card's name and words are never squeezed by its picture", async ({ page }) => {
  const directory = "C:/OpenRho/Atlas"
  await mockWorkspace(page, { name: "Atlas", directory, project: { name: "Atlas" }, sessions: [] })
  await page.route("**/api/experimental/addon*", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: '{"unreachable":false,"items":[]}' }),
  )
  await page.route(/\/api\/experimental\/(machine-memory|chat-connectors|rhobear\/servers\/order)/, (route) =>
    route.fulfill({ status: 404, contentType: "application/json", body: "{}" }),
  )
  await page.goto("/")
  await expect(page.getByRole("heading", { name: "What can I do for you?" })).toBeVisible()
  await page.locator('[data-component="openrho-sidebar"]').getByRole("button", { name: "Marketplace" }).click()

  const words = page.locator(".or-market-deck[data-mode='grid'] .or-market-words")
  await expect(words.first()).toBeVisible()
  await page.screenshot({ path: "e2e/test-results/walk-market.png" })

  const squeezed = await words.evaluateAll((cards) =>
    cards.flatMap((card) =>
      [...card.querySelectorAll<HTMLElement>(":scope > b, :scope > span")]
        // A name takes one line and the words at most two; each gets all the lines it has.
        .filter((part) => {
          const line = parseFloat(getComputedStyle(part).lineHeight)
          const lines = part.tagName === "B" ? 1 : 2

          return part.getBoundingClientRect().height < Math.min(part.scrollHeight, line * lines) - 1
        })
        .map((part) => part.textContent),
    ),
  )
  expect(squeezed).toEqual([])
})

test("Memory says no chat folder's name, and its search box shows its whole line", async ({ page }) => {
  await setupTimeline(page, {
    viewport: { width: 1024, height: 744 },
    messages: [userMessage()],
    memory: [
      {
        note: "openrho:hello",
        title: "Say hello in five words.",
        project: "/home/e2e/OpenRho/Chats/2026-12-26-eef40d52",
        at: Date.UTC(2026, 11, 26, 12, 6),
        parts: [{ role: "user", text: "Say hello in five words." }],
      },
    ],
  })
  await openPlace(page, "Memory")
  const panel = page.locator('[data-component="openrho-panel"]')

  await expect(panel.getByRole("heading", { name: "Say hello in five words." })).toBeVisible()
  await expect(panel.getByText(/^Saved December 26, 2026/)).toBeVisible()
  await page.screenshot({ path: "e2e/test-results/walk-memory.png" })
  await expect(panel).not.toContainText("eef40d52")
  // The second button stays, and names the chat in plain words.
  await expect(panel.getByRole("button", { name: "Delete all of this chat" })).toHaveCount(1)

  const search = panel.locator("input[placeholder]").first()
  const over = await search.evaluate((input: HTMLInputElement) => {
    const style = getComputedStyle(input)
    const pen = document.createElement("canvas").getContext("2d")!
    pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
    const room = input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)

    return Math.ceil(pen.measureText(input.placeholder).width - room)
  })
  expect(over).toBeLessThanOrEqual(0)
})

const firstScreen = async (page: Page, directory: string, extra: Partial<Parameters<typeof mockWorkspace>[1]> = {}) => {
  await mockWorkspace(page, {
    name: "Walk",
    directory,
    sessions: [],
    provider: NO_PROVIDER,
    seed: { tabs: [{ draft: "draft_walk", directory }] },
    ...extra,
  })
  await page.addInitScript(() => localStorage.setItem("openrho:opening", "1"))
  await page.route("**/api/experimental/harness/sessions*", (route) =>
    route.fulfill({ json: { data: { sessions: [], truncated: false } } }),
  )
  await page.route(
    (url) => url.pathname === "/api/experimental/rhobear/profile",
    (route) => route.fulfill({ json: { account: null, profile: null, device: null } }),
  )
  await page.goto(draftHref("draft_walk"))
  const slides = page.locator(".first-minute")
  await expect(slides.getByRole("heading", { name: "This is OpenRho.", exact: true })).toBeVisible({ timeout: 50_000 })

  return slides
}

test("no needle of the first screen's water runs through its words", async ({ page }) => {
  const slides = await firstScreen(page, "C:/OpenRho/WalkWater")
  const lines = slides.locator(".first-welcome-copy p")
  // The words are taken away and what stays behind them is looked at: it must be one plain ground.
  await page.addStyleTag({ content: ".first-welcome-copy p, .first-welcome-copy h1 { color: transparent !important }" })

  for (const line of await lines.all()) {
    const box = await line.evaluate((element) => {
      const range = document.createRange()
      range.selectNodeContents(element)
      const rect = range.getBoundingClientRect()

      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
    })
    const shot = (await page.screenshot({ clip: box, animations: "disabled" })).toString("base64")
    const spread = await page.evaluate(async (data) => {
      const image = new Image()
      image.src = `data:image/png;base64,${data}`
      await image.decode()
      const canvas = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height })
      const pen = canvas.getContext("2d")!
      pen.drawImage(image, 0, 0)
      const pixels = pen.getImageData(0, 0, image.width, image.height).data
      const reds = Array.from({ length: pixels.length / 4 }, (_, index) => pixels[index * 4]!)

      return reds.reduce((most, red) => Math.max(most, red), 0) - reds.reduce((least, red) => Math.min(least, red), 255)
    }, shot)
    expect(spread).toBeLessThanOrEqual(8)
  }
})

test("waiting for the sign-in mail, the orb's word is Waiting", async ({ page }) => {
  const slides = await firstScreen(page, "C:/OpenRho/WalkMail", {
    integrations: [
      {
        id: "rhobear",
        name: "RHOBEAR",
        methods: [{ type: "oauth", id: "email", label: "Email me a sign-in link" }],
        connections: [],
      },
    ],
    onIntegrationOAuth: () => ({ url: "https://example.test/sign-in" }),
  })
  const press = (name: string | RegExp) => slides.getByRole("button", { name, exact: typeof name === "string" })

  await press("Show me").click()

  while (!(await slides.getByRole("heading", { name: "How do you want to start?" }).isVisible())) {
    const title = await slides.getByRole("heading").first().textContent()
    await press("Next").click()
    await expect(slides.getByRole("heading").first()).not.toHaveText(title!)
  }

  await press(/^Sign in with RHOBEAR/).click()
  await press("Email me a link").click()
  await slides.getByRole("textbox", { name: "Your email address" }).fill("walk@example.test")
  await press("Email me a link").click()
  await expect(slides.getByRole("heading", { name: "Look in your mail" })).toBeVisible()
  await page.screenshot({ path: "e2e/test-results/walk-mail.png" })
  await expect(slides.locator(".first-orb")).toHaveText("Waiting")
})
