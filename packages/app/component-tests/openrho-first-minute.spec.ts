import type { Page } from "@playwright/test"
import { expect, test } from "../../lab/playwright/test"

const PAGE = "app-openrho-first-minute--fresh-install"

// These cases are about the slides; the opening has its own.
const past = (page: Page) => page.addInitScript(() => localStorage.setItem("openrho:opening", "1"))

// What the lab's server was sent, left on the window.
type Sent = {
  openrhoSaved?: object
  openrhoImported?: string[]
  openrhoConfig?: { mcp: { servers: object } }
  openrhoOpened?: string
}

const sent = (page: Page) =>
  page.evaluate((): Sent => {
    const { openrhoSaved, openrhoImported, openrhoConfig, openrhoOpened } = Object.assign<Sent, object>({}, window)

    return { openrhoSaved, openrhoImported, openrhoConfig, openrhoOpened }
  })

const heading = (page: Page, name: string) => page.getByRole("heading", { level: 1, name })

const WELCOME = "This is OpenRho."

const WORK = "What do you do?"

const HANDS = "Give it hands."

const HOME = "An agent that never sleeps."

const START = "How do you want to start?"

/** From the first picture to the slide with this heading, with Next on every one before it. */
const reach = async (page: Page, title: string) => {
  await page.getByRole("button", { name: "Show me" }).click()

  for (let slide = 0; slide < 6; slide++) {
    if (await heading(page, title).isVisible()) return
    await page.getByRole("button", { name: "Next", exact: true }).click()
  }

  await expect(heading(page, title)).toBeVisible()
}

const skip = (page: Page) => page.getByRole("button", { name: "Skip", exact: true }).click()

/** Past everything there is to see and out, with no model picked. */
const lookAround = async (page: Page) => {
  await skip(page)
  await page.getByRole("button", { name: "Just look around" }).click()
}

const minute = (page: Page) => page.locator('[data-component="first-minute"]')

test("the opening is skipped with any key, plays once, and never again", async ({ mount, page }) => {
  await mount(PAGE)
  await expect(page.locator(".first-opening")).toBeVisible()
  await page.keyboard.press("x")
  await expect(page.locator(".first-opening")).toHaveCount(0)
  await expect(heading(page, WELCOME)).toBeFocused()

  await mount(PAGE)
  await expect(heading(page, WELCOME)).toBeVisible()
  await expect(page.locator(".first-opening")).toHaveCount(0)
})

test("a film that can't play falls back to the drawn opening, which ends by itself", async ({ mount, page }) => {
  await page.route(/claw[^?]*\.webm$/, (route) => route.abort())
  await mount(PAGE)
  await expect(page.locator(".first-opening[data-drawn]")).toBeVisible()
  await expect(heading(page, WELCOME)).toBeVisible({ timeout: 6000 })
})

test("with reduced motion there is no film", async ({ mount, page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await mount(PAGE)
  await expect(heading(page, WELCOME)).toBeVisible()
  await expect(page.locator("video")).toHaveCount(0)
})

test("on the desktop the film plays while the app starts, and its last picture waits for it", async ({
  mount,
  page,
}) => {
  await mount(PAGE, { args: { desktop: true } })
  await expect(page.locator(".first-opening")).toBeVisible()
  await page.keyboard.press("x")

  // Skipped, and the server is not up yet: the logo stays, with a word on what it waits for.
  await expect(page.getByRole("status")).toHaveText("Starting OpenRho…")
  await expect(page.locator(".first-opening")).toBeVisible()
  await page.evaluate(() => window.dispatchEvent(new Event("lab:started")))
  await expect(heading(page, WELCOME)).toBeVisible()
  await expect(page.locator(".first-opening")).toHaveCount(0)
})

test("someone who has answered already gets the film once and then their app", async ({ mount, page }) => {
  await mount(PAGE, { args: { desktop: true, answered: true } })
  await expect(page.locator(".first-opening")).toBeVisible()
  await page.keyboard.press("x")
  await page.evaluate(() => window.dispatchEvent(new Event("lab:started")))
  await expect(page.locator(".first-opening")).toHaveCount(0)
  await expect(page.getByText("The app, loading behind.")).toBeVisible()
  await expect(minute(page)).toHaveCount(0)
})

test("the pictures come in their order, Back goes one back, and Skip leads to how to start", async ({
  mount,
  page,
}) => {
  await past(page)
  await mount(PAGE)
  await page.getByRole("button", { name: "Show me" }).click()

  for (const title of [
    WORK,
    "Make a picture, search the web, talk out loud: one app.",
    "Use any model: ours, your own key, or free ones on your own computer.",
    "Your chats and files stay with you.",
    HANDS,
    HOME,
  ]) {
    await expect(heading(page, title)).toBeFocused()

    if (title !== HOME) await page.getByRole("button", { name: "Next", exact: true }).click()
  }

  await page.getByRole("button", { name: "Back" }).click()
  await expect(heading(page, HANDS)).toBeVisible()
  await skip(page)
  await expect(heading(page, START)).toBeVisible()
  await page.getByRole("button", { name: "Back" }).click()
  await expect(heading(page, HANDS)).toBeVisible()
})

test("what a person does is kept when they go on, and nothing is asked of who says nothing", async ({
  mount,
  page,
}) => {
  await past(page)
  await mount(PAGE)
  await reach(page, WORK)
  await page.getByRole("button", { name: "Developer" }).click()
  await expect(page.getByRole("button", { name: "Developer" })).toHaveAttribute("aria-pressed", "true")
  await page.getByRole("button", { name: "Next", exact: true }).click()
  await expect
    .poll(async () => (await sent(page)).openrhoSaved)
    .toEqual({ role: "developer", role_other: null, answers: { remember: true } })
})

test("their own words for the work are kept beside the cards, and saved with the answers", async ({ mount, page }) => {
  await past(page)
  await mount(PAGE)
  await reach(page, WORK)
  await page.getByRole("textbox", { name: "Something else" }).fill("plumber")
  await page.getByRole("button", { name: "Next", exact: true }).click()
  await expect
    .poll(async () => (await sent(page)).openrhoSaved)
    .toEqual({ role: "other", role_other: "plumber", answers: { remember: true } })
})

test("the hands slide stands the connectors that fit the work first", async ({ mount, page }) => {
  await past(page)
  await mount(PAGE)
  await reach(page, WORK)
  await page.getByRole("button", { name: "Developer" }).click()

  for (let slide = 0; slide < 4; slide++) await page.getByRole("button", { name: "Next", exact: true }).click()
  await expect(heading(page, HANDS)).toBeVisible()

  const names = await page
    .locator(".first-hand")
    .evaluateAll((hands) => hands.map((hand) => hand.querySelector("small")?.textContent ?? ""))

  // RHOBEAR's own stand first, then the common ones, the fitting one first in each.
  const common = page.locator(".first-hand-group:nth-of-type(2) ~ .first-hand").first().locator("small").first()

  expect(names[0]).toBe("Search")
  await expect(common).toHaveText("GitHub")
})

test("no hand is ticked for the person, and the ticked ones are kept in the settings", async ({ mount, page }) => {
  await past(page)
  await mount(PAGE)
  await reach(page, HANDS)
  const hands = page.locator(".first-hand")
  await expect(hands).toHaveCount(9)
  await expect(page.locator('.first-hand[aria-pressed="true"]')).toHaveCount(0)

  // DeskRho is bought on its own page: its tick opens that, and there is nothing to add here.
  await page.getByRole("button", { name: /DeskRho/ }).click()
  expect((await sent(page)).openrhoOpened).toBe("https://rhobear.ai/deskrho")
  await page.getByRole("button", { name: /Imagine/ }).click()
  await page.getByRole("button", { name: /Gmail/ }).click()
  await expect(page.getByText("3 picked.")).toBeVisible()
  await page.getByRole("button", { name: "Next", exact: true }).click()
  await expect(heading(page, HOME)).toBeVisible()
  expect(Object.keys((await sent(page)).openrhoConfig?.mcp.servers ?? {})).toEqual(["rhobear", "composio"])
})

test("hands that can't be saved say so and stay ticked", async ({ mount, page }) => {
  await past(page)
  await mount(PAGE, { args: { adds: false } })
  await reach(page, HANDS)
  await page.getByRole("button", { name: /Gmail/ }).click()
  await page.getByRole("button", { name: "Next", exact: true }).click()
  await expect(page.getByRole("alert")).toHaveText("Nothing was added. Try again, or add them later in Marketplace.")
  await expect(page.getByRole("button", { name: /Gmail/ })).toHaveAttribute("aria-pressed", "true")
})

test("server prices are the live catalog's, and nothing stands there before they came", async ({ mount, page }) => {
  await past(page)
  await mount(PAGE)
  await page.evaluate(() => document.documentElement.setAttribute("data-prices", "wait"))
  await reach(page, HOME)
  await expect(page.locator(".first-server-price")).toHaveCount(0)
  await page.evaluate(() => document.documentElement.removeAttribute("data-prices"))
  await expect(page.locator(".first-server-price")).toHaveText(/^From \$\d+(\.\d\d)? a month$/)
  await page.getByRole("button", { name: "See every server" }).click()
  expect((await sent(page)).openrhoOpened).toContain("rhobear.ai")
})

test("a pasted key is tried on a real model; then the found chats, the guard and the end", async ({ mount, page }) => {
  await past(page)
  await mount(PAGE)
  await skip(page)
  await page.getByRole("button", { name: /^Add an API key/ }).click()
  await page.getByRole("textbox").fill("sk-ant-lab-works")
  await page.getByRole("button", { name: "Check it and start" }).click()
  await expect(heading(page, "You already have 2 chats from Claude Code and 1 from Codex.")).toBeVisible({
    timeout: 20_000,
  })
  await page.getByRole("button", { name: "Yes, show them here" }).click()
  await expect(heading(page, "How freely may your AI work?")).toBeVisible()
  expect((await sent(page)).openrhoImported).toEqual(["claude:1", "claude:2", "codex:1"])
})

test("RHOBEAR's sign-in offers its four doors, and Back leads out of it", async ({ mount, page }) => {
  await past(page)
  await mount(PAGE)
  await skip(page)
  await page.getByRole("button", { name: /^Sign in with RHOBEAR/ }).click()
  await expect(heading(page, "Sign in with RHOBEAR")).toBeVisible()

  for (const name of ["Continue with Apple", "Continue with Google", "Continue with GitHub", "Email me a link"])
    await expect(page.getByRole("button", { name })).toBeVisible()

  await page.getByRole("button", { name: "Back" }).click()
  await expect(heading(page, START)).toBeVisible()
})

test("leaving waits for the answers, and says so when they could not be kept", async ({ mount, page }) => {
  await past(page)
  await mount(PAGE, { args: { saves: false } })
  await reach(page, WORK)
  await page.getByRole("button", { name: "Developer" }).click()
  await lookAround(page)
  await expect(page.getByRole("alert")).toContainText("Your answers weren't saved. Try again, or leave without them.")

  // Back in reach: the same press now keeps them and closes.
  await page.evaluate(() => document.documentElement.setAttribute("data-saves", "1"))
  await page.getByRole("button", { name: "Try again" }).click()
  await expect(minute(page)).toHaveCount(0)
  expect((await sent(page)).openrhoSaved).toMatchObject({ role: "developer" })
})

test("nothing can be changed while leaving waits for a slow save", async ({ mount, page }) => {
  await past(page)
  await mount(PAGE)
  await skip(page)
  await page.evaluate(() => document.documentElement.setAttribute("data-hold", "1"))
  await page.getByRole("button", { name: "Just look around" }).click()
  await expect(page.getByRole("button", { name: "Back" })).toBeDisabled()
  await expect(page.locator(".first-slide")).toHaveAttribute("inert", "")
  await page.evaluate(() => document.documentElement.removeAttribute("data-hold"))
  await expect(minute(page)).toHaveCount(0)
  expect((await sent(page)).openrhoSaved).toEqual({ answers: { completed: true } })
})

test("answers that were never kept are asked for again next time", async ({ mount, page }) => {
  await past(page)
  await mount(PAGE, { args: { saves: false } })
  await lookAround(page)
  await page.getByRole("button", { name: "Leave without them" }).click()
  await expect(minute(page)).toHaveCount(0)
  await mount(PAGE, { args: { saves: false } })
  await expect(heading(page, WELCOME)).toBeVisible()
})

test("someone who skipped everything and then signs in is not asked again", async ({ mount, page }) => {
  await past(page)
  await mount(PAGE)
  await expect(heading(page, WELCOME)).toBeVisible()
  await lookAround(page)
  await expect(minute(page)).toHaveCount(0)

  const read = page.waitForResponse((response) => response.url().includes("/rhobear/profile")).catch(() => undefined)
  await page.evaluate(() => {
    document.documentElement.dataset.account = "acct_1"
    window.dispatchEvent(new Event("focus"))
  })
  await Promise.race([read, page.waitForTimeout(1500)])
  await page.waitForTimeout(500)
  await expect(minute(page)).toHaveCount(0)
})

test("signing in takes the answers along without asking, and nobody is asked again", async ({ mount, page }) => {
  await past(page)
  await mount(PAGE, { args: { answered: true } })
  await page.evaluate(() => {
    document.documentElement.dataset.account = "acct_1"
    window.dispatchEvent(new Event("focus"))
  })
  await expect
    .poll(async () => (await sent(page)).openrhoSaved)
    .toEqual({
      role: "developer",
      role_other: null,
      view_mode: "builder",
      answers: { remember: true, completed: true },
    })
  await page.waitForTimeout(500)
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await expect(minute(page)).toHaveCount(0)
})

test("Settings plays it again, film and all", async ({ mount, page }) => {
  await past(page)
  await mount(PAGE, { args: { settings: true } })
  await lookAround(page)
  await expect(minute(page)).toHaveCount(0)
  await page.getByRole("button", { name: "Show", exact: true }).click()
  await expect(page.locator(".first-opening")).toBeVisible()
  await page.keyboard.press("x")
  await expect(heading(page, WELCOME)).toBeVisible()
  await lookAround(page)
  await expect(minute(page)).toHaveCount(0)
})

test("every slide fits a phone's width", async ({ mount, page }) => {
  await past(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await mount(PAGE)

  const fits = async () => {
    const step = page.locator(".first-slide > main")
    await expect(step).toBeVisible()
    expect(await step.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)
  }

  await fits()
  await page.getByRole("button", { name: "Show me" }).click()

  for (let slide = 0; slide < 6; slide++) {
    await fits()
    await page.getByRole("button", { name: "Next", exact: true }).click()
  }

  await expect(heading(page, START)).toBeVisible()
  await fits()
})
