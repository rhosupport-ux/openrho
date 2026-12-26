import { expect, test, type Page } from "@playwright/test"
import { ALL_CHATS } from "../../src/openrho/home-start"
import { mockWorkspace } from "../utils/workspace"

test.use({ viewport: { width: 1440, height: 900 } })

// A network that changes while the app starts (Wi-Fi comes up late) ends every call that is on its way.
const drop = (page: Page, milliseconds: number, path = "/api/") => {
  const first = { at: 0 }

  return page.route(
    (url) => url.pathname.startsWith(path),
    (route) => {
      first.at ||= Date.now()

      return Date.now() - first.at < milliseconds ? route.abort("failed") : route.fallback()
    },
  )
}

const side = (page: Page, name: string) => page.locator(".openrho-sides").getByRole("button", { name, exact: true })

// Somebody without chats, who starts in Chat. Only that side asks which connectors a chat uses.
const newcomer = async (page: Page) => {
  await mockWorkspace(page, { name: "Dropped", sessions: [] })
  await page.route(
    (url) => url.pathname === "/api/experimental/chat-connectors",
    (route) => route.fulfill({ status: 503, json: {} }),
  )
}

// Which side somebody starts on is found out once, at the first start, and kept.
test("calls dropped at the first start: the chats show, and somebody who has chats stays on Code", async ({ page }) => {
  await mockWorkspace(page, { name: "Dropped" })
  await drop(page, 2_000)
  await page.goto(ALL_CHATS)

  // After ten seconds the app stops waiting for an answer.
  await page.waitForTimeout(11_000)
  await expect(side(page, "Code")).toHaveAttribute("aria-pressed", "true")
  await expect(page.locator('[data-component="openrho-sidebar"]').getByText("Dropped").first()).toBeVisible()
  await expect(page.getByText("Your chats show up here.")).toHaveCount(0)
})

for (const [lost, path, milliseconds] of [
  ["no answer at all", "/api/", Number.POSITIVE_INFINITY],
  ["no answer to who this is", "/api/experimental/rhobear/profile", Number.POSITIVE_INFINITY],
  ["an answer that comes too late", "/api/experimental/rhobear/profile", 11_000],
] as const) {
  test(`${lost} at the first start: Code for now, and the next start asks again`, async ({ page }) => {
    await newcomer(page)
    await drop(page, milliseconds, path)
    await page.goto("/")
    await page.waitForTimeout(16_000)
    await expect(side(page, "Code")).toHaveAttribute("aria-pressed", "true")

    // Now the answers come at once.
    await page.unrouteAll({ behavior: "ignoreErrors" })
    await newcomer(page)
    await page.goto("/")
    await expect(side(page, "Chat")).toHaveAttribute("aria-pressed", "true", { timeout: 15_000 })
  })
}

test("without an answer a side somebody presses is kept, also the one the app started on", async ({ page }) => {
  await newcomer(page)
  await drop(page, Number.POSITIVE_INFINITY, "/api/experimental/rhobear/profile")
  await page.goto("/")
  await page.waitForTimeout(16_000)

  for (const name of ["Chat", "Code"]) {
    await side(page, name).click()
    // The window goes on to that side's page, and follows it.
    await page.waitForTimeout(3_000)
    await expect(side(page, name)).toHaveAttribute("aria-pressed", "true")
  }

  await page.unrouteAll({ behavior: "ignoreErrors" })
  await newcomer(page)
  await page.goto("/")
  await page.waitForTimeout(3_000)
  await expect(side(page, "Code")).toHaveAttribute("aria-pressed", "true")
})
