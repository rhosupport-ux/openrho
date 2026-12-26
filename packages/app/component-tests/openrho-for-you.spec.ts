import { expect, test } from "../../lab/playwright/test"
import type { Page } from "@playwright/test"

type Mode = "ok" | "hang" | "fail"

type Card = {
  id: string
  sessionID: string
  time: number
  title: string
  asks: boolean
  choices?: { label: string }[]
}

type Driver = {
  add: (id: string, title: string, card: Card, asks: boolean) => void
  replace: (id: string, card: Card | undefined) => void
  prompt: (mode: Mode) => void
  patch: (mode: Mode) => void
  resolve: () => void
  reject: () => void
  patches: () => string[]
}

declare global {
  interface Window {
    /** The For You failures story sets this when it mounts. */
    openrhoForYou: Driver
  }
}

const card = (page: Page, title: string) =>
  page.locator("article.openrho-for-you-card").filter({ has: page.getByRole("heading", { name: title }) })

const add = (page: Page, id: string, title: string, cardID: string, asks: boolean, time: number) =>
  page.evaluate(
    (input) => {
      const card: Card = {
        id: input.cardID,
        sessionID: input.id,
        time: input.time,
        title: input.title,
        asks: input.asks,
      }

      if (input.asks) card.choices = [{ label: "Yes" }, { label: "No" }]
      window.openrhoForYou.add(input.id, input.title, card, input.asks)
    },
    { id, title, cardID, asks, time },
  )

const replace = (page: Page, id: string, value: Card) =>
  page.evaluate(
    (input) => {
      window.openrhoForYou.replace(input.id, input.value)
    },
    { id, value },
  )

const hold = (page: Page, write: "prompt" | "patch", mode: Mode) =>
  page.evaluate(
    (input) => {
      window.openrhoForYou[input.write](input.mode)
    },
    { write, mode },
  )

const settle = (page: Page, answer: "resolve" | "reject") =>
  page.evaluate((name) => {
    window.openrhoForYou[name]()
  }, answer)

const patches = (page: Page) =>
  page.evaluate(() => window.openrhoForYou.patches())

// The first page on a cold Lab server compiles the app's modules; the story's driver is ready when it is on window.
test.describe.configure({ timeout: 180_000 })

test.beforeEach(async ({ page }) => {
  await page.goto("/?id=app-openrho-for-you--failures")
  await page.waitForFunction(() => "openrhoForYou" in window, null, { timeout: 120_000 })
})

test("an answer that fails keeps its card, says why, and is not taken as sent when a newer card arrives", async ({
  page,
}) => {
  await add(page, "ses_a", "Chat A", "call_a", true, 2)
  await add(page, "ses_b", "Chat B", "call_b", true, 1)
  await expect(card(page, "Chat A")).toBeVisible()

  await hold(page, "prompt", "hang")
  await page.getByRole("button", { name: /Yes/ }).click()
  await add(page, "ses_c", "Chat C", "call_c", true, 3)

  await expect(card(page, "Chat A")).toBeVisible()
  await settle(page, "reject")

  await expect(card(page, "Chat A").getByRole("alert")).toHaveText(/did not send/)
})

test("Done that fails keeps its card and says why when a newer card arrives", async ({ page }) => {
  await add(page, "ses_b", "Chat B", "call_b", false, 2)
  await expect(card(page, "Chat B")).toBeVisible()

  await hold(page, "patch", "hang")
  await page.getByRole("button", { name: "Done", exact: true }).click()
  await add(page, "ses_c", "Chat C", "call_c", true, 3)

  await expect(card(page, "Chat B")).toBeVisible()
  await settle(page, "reject")

  await expect(card(page, "Chat B").getByRole("alert")).toHaveText(/did not go/)
})

test("Undo leaves a card the chat put up since, and writes nothing over it", async ({ page }) => {
  await add(page, "ses_b", "Chat B", "call_b", false, 2)
  await page.getByRole("button", { name: "Done", exact: true }).click()
  await expect(page.getByText("Done. The card is gone.")).toBeVisible()

  await replace(page, "ses_b", { id: "call_b2", sessionID: "ses_b", time: 9, title: "Card B2", asks: false })
  await expect(card(page, "Card B2")).toBeVisible()

  await page.getByRole("button", { name: "Undo" }).click()

  await expect(card(page, "Card B2")).toBeVisible()
  expect((await patches(page)).filter((body) => body.includes('"call_b"'))).toEqual([])
})

test("Later during a send says nothing and leaves the card where it is", async ({ page }) => {
  await add(page, "ses_a", "Chat A", "call_a", true, 2)
  await add(page, "ses_b", "Chat B", "call_b", true, 1)

  await hold(page, "prompt", "hang")
  await page.getByRole("button", { name: /Yes/ }).click()
  await page.getByRole("button", { name: "Later", exact: true }).click()
  // A notice enters with an animation; give it the moment it needs before saying it did not come.
  await page.waitForTimeout(500)

  // Read now, not after the notice has had time to leave: a notice that is there for its five seconds is a notice.
  expect(await page.getByRole("button", { name: "Undo" }).count()).toBe(0)
  await expect(card(page, "Chat A")).toBeVisible()
  await settle(page, "resolve")
})

test("a failure stays on its card, and a card that arrives after it carries no failure", async ({ page }) => {
  await add(page, "ses_b", "Chat B", "call_b", false, 2)
  await hold(page, "patch", "fail")
  await page.getByRole("button", { name: "Done", exact: true }).click()

  await expect(card(page, "Chat B").getByRole("alert")).toHaveText(/did not go/)

  await add(page, "ses_d", "Chat D", "call_d", true, 3)

  await expect(card(page, "Chat D")).toBeVisible()
  expect(await card(page, "Chat D").getByRole("alert").count()).toBe(0)
})

test("the story's own box is the standard composer, as the app shows it", async ({ page }) => {
  await page.goto("/?id=app-openrho-for-you--three-cards")
  await page.waitForSelector('[data-action="composer-submit"]', { timeout: 120_000 })

  // The round frame button (`or-go`) stands only inside the frame; the app's panel stands outside it.
  await expect(page.locator('[data-action="composer-submit"]')).toHaveClass(/rounded-md/)
})