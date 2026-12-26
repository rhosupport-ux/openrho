import { expect, test } from "@playwright/test"
import { sessionHref } from "../utils/app"
import { mockWorkspace } from "../utils/workspace"

test("says, with a sound, when a pull request goes in", async ({ page }) => {
  // The watcher looks once a minute; the toast may come from its first look or a later one.
  test.setTimeout(540_000)
  const workspace = await mockWorkspace(page, { name: "Pull news" })
  const github = { state: "open", looks: 0 }

  await page.addInitScript(() => {
    const played: string[] = []
    Object.assign(window, { played })
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
      played.push(this.src)

      return Promise.resolve()
    }
  })
  await page.route("**/api/experimental/github/pull*", (route) => {
    github.looks += 1

    return route.fulfill({
      json: {
        access: "ready",
        items: [
          {
            number: 7,
            title: "Fix the door",
            state: github.state,
            url: "https://github.com/rhobear75/rho/pull/7",
            branch: "fix",
            base: "main",
            author: "me",
            updatedAt: "2026-12-24T10:00:00Z",
            checks: null,
            review: null,
            repo: "rhobear75/rho",
            needsYou: false,
          },
        ],
      },
    })
  })

  await page.goto(sessionHref(workspace.sessions[0]!.id))
  await expect(page.getByRole("button", { name: /^Places/ })).toBeVisible({ timeout: 180_000 })
  // Any look before the flip saw it open: ChatPulls' fetch or the watcher's own. The watcher's next look finds it
  // merged, against that fetch when it has not looked yet, or against its own last look when it has.
  await expect.poll(() => github.looks, { timeout: 120_000 }).toBeGreaterThan(0)
  await expect(page.getByText("Pull request merged")).toHaveCount(0)
  github.state = "merged"

  await expect(page.getByText("Pull request merged")).toBeVisible({ timeout: 150_000 })
  await expect(page.getByText("rhobear75/rho #7: Fix the door")).toBeVisible()
  await expect.poll(() => page.evaluate("window.played.length")).toBe(1)
  await page.screenshot({ path: "test-results/pull-news.png" })
})
