import { expect, test } from "@playwright/test"
import { NO_PROVIDER, draftHref } from "../utils/app"
import { mockWorkspace } from "../utils/workspace"

// A 1280x800 Windows laptop: the taskbar and the app's own title bar leave the slides 712. Nothing a newcomer must press
// may be cut off there.
test.use({ serviceWorkers: "block", viewport: { width: 1280, height: 712 } })

test.slow()

// The second is what a 1024x768 Mac leaves the app under its menu bar and over its dock.
for (const viewport of [
  { width: 1280, height: 712 },
  { width: 1024, height: 672 },
])
  test(`the first questions fit ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport)
    const directory = "C:/OpenRho/FirstFit"
    await mockWorkspace(page, {
      name: "FirstFit",
      directory,
      sessions: [],
      provider: NO_PROVIDER,
      // The longest name in the real catalog decides how wide the provider box wants to be.
      integrations: [
        { id: "openai", name: "OpenAI", methods: [{ type: "key" }], connections: [] },
        { id: "long", name: "Alibaba Coding Plan (China mainland)", methods: [{ type: "key" }], connections: [] },
      ],
      seed: { tabs: [{ draft: "draft_first_fit", directory }] },
    })
    await page.addInitScript(() => localStorage.setItem("openrho:opening", "1"))
    await page.route("**/api/experimental/harness/sessions*", (route) =>
      route.fulfill({ json: { data: { sessions: [], truncated: false } } }),
    )
    await page.route(
      (url) => url.pathname === "/api/experimental/rhobear/profile",
      (route) => route.fulfill({ json: { account: null, profile: null, device: null } }),
    )
    await page.goto(draftHref("draft_first_fit"))

    const slides = page.locator(".first-minute")
    const heading = (name: string) => slides.getByRole("heading", { name, exact: true })
    const press = (name: string) => slides.getByRole("button", { name, exact: true })
    await expect(heading("This is OpenRho.")).toBeVisible({ timeout: 50_000 })
    await expect(press("Show me")).toBeInViewport({ ratio: 1 })
    await press("Show me").click()

    for (const name of [
      "What do you do?",
      "Make a picture, search the web, talk out loud: one app.",
      "Use any model: ours, your own key, or free ones on your own computer.",
      "Your chats and files stay with you.",
      "Give it hands.",
      "An agent that never sleeps.",
    ]) {
      await expect(heading(name)).toBeInViewport({ ratio: 1 })
      await expect(press("Next")).toBeInViewport({ ratio: 1 })
      // A column taller than the window scrolls. Nothing in it may start above where scrolling can reach.
      const above = await slides.evaluate((element) =>
        [...element.querySelectorAll(".first-step")].flatMap((step) => {
          step.scrollTop = 0
          const top = step.getBoundingClientRect().top

          return [...step.children]
            .filter((child) => child.getBoundingClientRect().top < top - 1)
            .map((child) => child.className)
        }),
      )
      expect(above, name).toEqual([])
      expect(await slides.evaluate((element) => element.scrollWidth <= element.clientWidth), name).toBe(true)
      await press("Next").click()
    }

    await expect(heading("How do you want to start?")).toBeInViewport({ ratio: 1 })
    await expect(press("Just look around")).toBeInViewport({ ratio: 1 })

    // A key that does not say whose it is asks for the provider, inside the window.
    await slides.getByRole("button", { name: /^Add an API key/ }).click()
    await slides.getByRole("textbox").first().fill("not-a-known-prefix-0123456789")
    const provider = slides.locator("select")
    await expect(provider).toBeInViewport({ ratio: 1 })
  })
