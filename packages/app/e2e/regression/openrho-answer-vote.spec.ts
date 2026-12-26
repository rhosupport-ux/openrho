import { expect, test } from "@playwright/test"
import { sessionHref } from "../utils/app"
import { mockWorkspace } from "../utils/workspace"

// The owner asked for thumbs up and down, so that reports reach us. Down asks why, and can have the model try again.
test("thumbs under an answer stay after a reload, and Try again sends the reason", async ({ page }) => {
  const prompts: string[] = []
  const safety: string[] = []
  await page.route("**/v1/safety/reports", (route) => {
    safety.push(route.request().url())

    return route.abort()
  })

  const workspace = await mockWorkspace(page, {
    name: "Votes",
    onPrompt: (prompt) => prompts.push(JSON.stringify(prompt.body)),
    pageMessages: () => ({
      items: [
        { id: "msg_user", type: "user", text: "What is two and two?", time: { created: 1 } },
        {
          id: "msg_answer",
          type: "assistant",
          agent: "build",
          model: { id: "model", providerID: "provider" },
          content: [{ type: "text", text: "Two and two make five." }],
          time: { created: 2, completed: 3 },
        },
      ],
    }),
  })

  await page.goto(sessionHref(workspace.sessions[0]!.id))

  const answer = page.locator('[data-component="text-part"]')
  const up = page.getByRole("button", { name: "Good answer" })
  const down = page.getByRole("button", { name: "Bad answer" })
  await answer.hover({ timeout: 120_000 })
  await up.click()
  await expect(up).toHaveAttribute("aria-pressed", "true")
  await answer.hover()
  await down.click()
  await expect(up).toHaveAttribute("aria-pressed", "false")
  await page.getByRole("textbox", { name: "What was wrong? (optional)" }).fill("It is four.")

  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, animations: "disabled" })
  await page.getByRole("button", { name: "Try again" }).click()

  await expect.poll(() => prompts.join()).toContain("It is four.")
  // A quality vote must not reach the safety inbox, where it would bury a real report.
  expect(safety).toEqual([])
  await page.reload()
  await expect(down).toHaveAttribute("aria-pressed", "true", { timeout: 30_000 })
})
